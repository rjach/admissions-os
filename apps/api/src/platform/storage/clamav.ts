import { connect, type Socket } from 'node:net';
import type { Logger } from 'pino';
import { MAX_UPLOAD_BYTES } from './upload-check';

/**
 * A client for clamd, the ClamAV scanning daemon, over its INSTREAM command.
 *
 * The file is streamed to clamd chunk by chunk and never held in memory whole.
 * Protocol, from the clamd manual: send `zINSTREAM\0`, then each chunk as a
 * 4-byte big-endian length followed by the bytes, then a zero length. clamd
 * answers `stream: OK`, `stream: <signature> FOUND` or `<message> ERROR`,
 * ended by a NUL because the command started with `z`.
 */

export interface ClamdAddress {
  host: string;
  port: number;
}

export interface ScanLimits {
  timeoutMs: number;
  /** Bytes sent before giving up. Matches the upload policy, so clamd never scans more than may be kept. */
  maxBytes: number;
}

export type ScanProblem =
  | 'not_configured'
  | 'unreachable'
  | 'timeout'
  | 'too_large'
  | 'source_error'
  | 'scanner_error'
  | 'unexpected_reply';

export type ScanVerdict =
  | { verdict: 'clean' }
  | { verdict: 'infected'; signature: string }
  | { verdict: 'failed'; problem: ScanProblem };

/** Scans one file. Never throws: every failure is a `failed` verdict. */
export type Scanner = (source: AsyncIterable<Uint8Array>) => Promise<ScanVerdict>;

const SCAN_TIMEOUT_MS = 60_000;
export const DEFAULT_SCAN_LIMITS: ScanLimits = {
  timeoutMs: SCAN_TIMEOUT_MS,
  maxBytes: MAX_UPLOAD_BYTES,
};

const INSTREAM_COMMAND = Buffer.from('zINSTREAM\0', 'latin1');
const LENGTH_PREFIX_BYTES = 4;
const END_OF_STREAM = Buffer.alloc(LENGTH_PREFIX_BYTES);
const REPLY_TERMINATOR = '\0';
/** clamd's verdicts are one short line. Anything longer is not clamd, so it is not read further. */
const MAX_REPLY_BYTES = 1024;

const CLEAN_REPLY = /^stream: OK$/;
const INFECTED_REPLY = /^stream: (.+) FOUND$/;
const ERROR_SUFFIX = 'ERROR';
const SIZE_LIMIT_REPLY = /size limit exceeded/i;

const failed = (problem: ScanProblem): ScanVerdict => ({ verdict: 'failed', problem });

/** A write to clamd failed, as opposed to a read from the file's source. */
class ClamdWriteError extends Error {
  constructor() {
    super('Writing to clamd failed');
    this.name = 'ClamdWriteError';
  }
}

/**
 * Reads clamd's answer to one INSTREAM command.
 *
 * @param reply - Everything clamd sent, with or without its NUL terminator
 * @returns The verdict the reply states
 */
export function parseClamdReply(reply: string): ScanVerdict {
  const text = reply.split(REPLY_TERMINATOR)[0]?.trim() ?? '';
  if (CLEAN_REPLY.test(text)) return { verdict: 'clean' };
  const infected = INFECTED_REPLY.exec(text);
  if (infected?.[1]) return { verdict: 'infected', signature: infected[1] };
  if (text.endsWith(ERROR_SUFFIX))
    return failed(SIZE_LIMIT_REPLY.test(text) ? 'too_large' : 'scanner_error');
  return failed('unexpected_reply');
}

function frame(chunk: Uint8Array): Buffer {
  const length = Buffer.alloc(LENGTH_PREFIX_BYTES);
  length.writeUInt32BE(chunk.length);
  return Buffer.concat([length, chunk]);
}

function write(socket: Socket, data: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.write(data, (error) => {
      if (error) reject(new ClamdWriteError());
      else resolve();
    });
  });
}

function connected(socket: Socket): Promise<boolean> {
  return new Promise((resolve) => {
    socket.once('connect', () => resolve(true));
    socket.once('error', () => resolve(false));
  });
}

/**
 * Resolves with what clamd sent once it sends its terminator or closes the
 * connection, or with undefined as soon as the reply grows past the cap.
 */
function readReply(socket: Socket): Promise<string | undefined> {
  return new Promise((resolve) => {
    let received = '';
    socket.setEncoding('latin1');
    socket.on('data', (data: string) => {
      received += data;
      if (received.length > MAX_REPLY_BYTES) {
        resolve(undefined);
        socket.destroy();
      } else if (received.includes(REPLY_TERMINATOR)) {
        resolve(received);
      }
    });
    socket.once('close', () => resolve(received));
  });
}

async function sendStream(
  socket: Socket,
  source: AsyncIterable<Uint8Array>,
  maxBytes: number,
): Promise<ScanVerdict | undefined> {
  await write(socket, INSTREAM_COMMAND);
  let sentBytes = 0;
  for await (const chunk of source) {
    sentBytes += chunk.length;
    if (sentBytes > maxBytes) return failed('too_large');
    await write(socket, frame(chunk));
  }
  await write(socket, END_OF_STREAM);
  return undefined;
}

async function exchange(
  socket: Socket,
  source: AsyncIterable<Uint8Array>,
  maxBytes: number,
): Promise<ScanVerdict> {
  const reply = readReply(socket);
  if (!(await connected(socket))) return failed('unreachable');
  try {
    const refusal = await sendStream(socket, source, maxBytes);
    if (refusal) return refusal;
  } catch (error) {
    // clamd closes the connection when it refuses a stream (over its own size
    // limit, for one), so a failed write still has an answer worth reading.
    if (!(error instanceof ClamdWriteError)) return failed('source_error');
  }
  const replyText = await reply;
  return replyText === undefined ? failed('unexpected_reply') : parseClamdReply(replyText);
}

/**
 * Streams one file to clamd and returns its verdict.
 *
 * @param source - The file's bytes, read once
 * @param address - Where clamd listens
 * @param limits - Time and size allowed for the scan
 * @returns The verdict. Failures (unreachable, timeout, too large, clamd error) are verdicts, never exceptions
 */
export async function scanWithClamd(
  source: AsyncIterable<Uint8Array>,
  address: ClamdAddress,
  limits: ScanLimits = DEFAULT_SCAN_LIMITS,
): Promise<ScanVerdict> {
  const socket = connect({ host: address.host, port: address.port });
  socket.on('error', () => undefined);
  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<ScanVerdict>((resolve) => {
    timer = setTimeout(() => resolve(failed('timeout')), limits.timeoutMs);
  });
  try {
    return await Promise.race([exchange(socket, source, limits.maxBytes), timedOut]);
  } finally {
    clearTimeout(timer);
    socket.destroy();
  }
}

/**
 * Builds the scanner the upload check uses.
 *
 * @param address - Where clamd listens, or undefined when it is not configured (allowed outside production)
 * @param logger - For the one line that says scanning is off
 * @returns A scanner. Without an address it fails every scan, so files stay in quarantine
 */
export function createScanner(
  address: ClamdAddress | undefined,
  logger: Pick<Logger, 'warn'>,
): Scanner {
  if (address) return (source) => scanWithClamd(source, address);
  return () => {
    logger.warn(
      { problem: 'not_configured' },
      'malware scanner not configured (CLAMAV_HOST and CLAMAV_PORT unset): the upload stays in quarantine',
    );
    return Promise.resolve(failed('not_configured'));
  };
}
