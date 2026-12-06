import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { captureLogs } from '../../test/log-capture';
import { createScanner, parseClamdReply, scanWithClamd, type ClamdAddress } from './clamav';

const INSTREAM_COMMAND = 'zINSTREAM\0';
const LENGTH_PREFIX_BYTES = 4;
const LIMITS = { timeoutMs: 2000, maxBytes: 64 };

interface ReceivedStream {
  command: string;
  chunks: Buffer[];
  terminated: boolean;
}

/** Splits what a client sent into the command, the framed chunks and the terminator. */
function decodeInstream(received: Buffer): ReceivedStream {
  const command = received.subarray(0, INSTREAM_COMMAND.length).toString('latin1');
  const chunks: Buffer[] = [];
  let offset = INSTREAM_COMMAND.length;
  while (offset + LENGTH_PREFIX_BYTES <= received.length) {
    const length = received.readUInt32BE(offset);
    offset += LENGTH_PREFIX_BYTES;
    if (length === 0) return { command, chunks, terminated: true };
    chunks.push(received.subarray(offset, offset + length));
    offset += length;
  }
  return { command, chunks, terminated: false };
}

type Behaviour = (socket: Socket, received: Buffer) => void;

let server: Server | undefined;

/** A stand-in for clamd that answers once the client has sent the terminator. */
async function fakeClamd(
  answer: Behaviour,
): Promise<{ address: ClamdAddress; seen: Buffer[]; closed: Promise<void> }> {
  const seen: Buffer[] = [];
  let markClosed: () => void = () => undefined;
  const closed = new Promise<void>((resolve) => (markClosed = resolve));
  server = createServer((socket) => {
    socket.on('close', () => markClosed());
    let received = Buffer.alloc(0);
    socket.on('data', (data) => {
      received = Buffer.concat([received, data]);
      seen[0] = received;
      if (decodeInstream(received).terminated) answer(socket, received);
    });
    socket.on('error', () => undefined);
  });
  await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { address: { host: '127.0.0.1', port }, seen, closed };
}

function reply(text: string): Behaviour {
  return (socket) => socket.end(`${text}\0`);
}

function chunksOf(...parts: string[]): AsyncIterable<Uint8Array> {
  return Readable.from(parts.map((part) => Buffer.from(part, 'latin1')));
}

afterEach(async () => {
  await new Promise<void>((resolve) => {
    if (!server) {
      resolve();
      return;
    }
    server.close(() => resolve());
    server = undefined;
  });
});

describe('scanWithClamd', () => {
  it('frames the stream as zINSTREAM with 4-byte big-endian lengths and a zero terminator', async () => {
    const { address, seen } = await fakeClamd(reply('stream: OK'));
    await scanWithClamd(chunksOf('%PDF-', 'synthetic'), address, LIMITS);
    const sent = seen[0] ?? Buffer.alloc(0);
    expect(decodeInstream(sent)).toEqual({
      command: INSTREAM_COMMAND,
      chunks: [Buffer.from('%PDF-'), Buffer.from('synthetic')],
      terminated: true,
    });
    expect(sent.subarray(-LENGTH_PREFIX_BYTES)).toEqual(Buffer.from([0, 0, 0, 0]));
  });

  it('reports a clean file', async () => {
    const { address } = await fakeClamd(reply('stream: OK'));
    await expect(scanWithClamd(chunksOf('%PDF-'), address, LIMITS)).resolves.toEqual({
      verdict: 'clean',
    });
  });

  it('reports the signature clamd found', async () => {
    const { address } = await fakeClamd(reply('stream: Synthetic.Test.Signature-1 FOUND'));
    await expect(scanWithClamd(chunksOf('x'), address, LIMITS)).resolves.toEqual({
      verdict: 'infected',
      signature: 'Synthetic.Test.Signature-1',
    });
  });

  it('reports an error clamd returned', async () => {
    const { address } = await fakeClamd(reply('Can not allocate memory ERROR'));
    await expect(scanWithClamd(chunksOf('x'), address, LIMITS)).resolves.toEqual({
      verdict: 'failed',
      problem: 'scanner_error',
    });
  });

  it('refuses a reply longer than any clamd verdict', async () => {
    const { address } = await fakeClamd(reply(`stream: ${'A'.repeat(2000)} FOUND`));
    await expect(scanWithClamd(chunksOf('x'), address, LIMITS)).resolves.toEqual({
      verdict: 'failed',
      problem: 'unexpected_reply',
    });
  });

  it('refuses a long reply that never sends its terminator', async () => {
    const { address } = await fakeClamd((socket) => {
      socket.write('A'.repeat(2000));
    });
    await expect(scanWithClamd(chunksOf('x'), address, LIMITS)).resolves.toEqual({
      verdict: 'failed',
      problem: 'unexpected_reply',
    });
  });

  it('gives up when clamd does not answer in time', async () => {
    const { address } = await fakeClamd(() => undefined);
    await expect(
      scanWithClamd(chunksOf('x'), address, { ...LIMITS, timeoutMs: 100 }),
    ).resolves.toEqual({ verdict: 'failed', problem: 'timeout' });
  });

  it('stops sending once the stream is over the size limit', async () => {
    const { address, seen, closed } = await fakeClamd(reply('stream: OK'));
    const verdict = await scanWithClamd(chunksOf('a'.repeat(40), 'b'.repeat(40)), address, LIMITS);
    expect(verdict).toEqual({ verdict: 'failed', problem: 'too_large' });
    await closed;
    expect(decodeInstream(seen[0] ?? Buffer.alloc(0)).chunks).toEqual([
      Buffer.from('a'.repeat(40)),
    ]);
  });

  it('accepts a stream of exactly the size limit', async () => {
    const { address } = await fakeClamd(reply('stream: OK'));
    await expect(
      scanWithClamd(chunksOf('a'.repeat(LIMITS.maxBytes)), address, LIMITS),
    ).resolves.toEqual({ verdict: 'clean' });
  });

  it('reports clamd refusing a stream over its own limit as too large', async () => {
    const { address } = await fakeClamd(reply('INSTREAM size limit exceeded. ERROR'));
    await expect(scanWithClamd(chunksOf('x'), address, LIMITS)).resolves.toEqual({
      verdict: 'failed',
      problem: 'too_large',
    });
  });

  it('reports a scanner that is not listening', async () => {
    const { address } = await fakeClamd(reply('stream: OK'));
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    server = undefined;
    await expect(scanWithClamd(chunksOf('x'), address, LIMITS)).resolves.toEqual({
      verdict: 'failed',
      problem: 'unreachable',
    });
  });

  it('reports a source that fails part way', async () => {
    const { address } = await fakeClamd(reply('stream: OK'));
    async function* failing(): AsyncIterable<Uint8Array> {
      yield Buffer.from('%PDF-');
      await Promise.resolve();
      throw new Error('synthetic read failure');
    }
    await expect(scanWithClamd(failing(), address, LIMITS)).resolves.toEqual({
      verdict: 'failed',
      problem: 'source_error',
    });
  });
});

describe('parseClamdReply', () => {
  it.each([
    ['stream: OK\0', { verdict: 'clean' }],
    ['stream: OK\n', { verdict: 'clean' }],
    ['stream: Eicar-Signature FOUND\0', { verdict: 'infected', signature: 'Eicar-Signature' }],
    [
      'stream: Heuristics.Encrypted.PDF FOUND\0',
      { verdict: 'infected', signature: 'Heuristics.Encrypted.PDF' },
    ],
    [
      'stream: Heuristics.Limits.Exceeded.MaxFileSize FOUND\0',
      { verdict: 'infected', signature: 'Heuristics.Limits.Exceeded.MaxFileSize' },
    ],
    ['INSTREAM size limit exceeded. ERROR\0', { verdict: 'failed', problem: 'too_large' }],
    ['lstat() failed. ERROR\0', { verdict: 'failed', problem: 'scanner_error' }],
    ['', { verdict: 'failed', problem: 'unexpected_reply' }],
    ['PONG\0', { verdict: 'failed', problem: 'unexpected_reply' }],
  ])('reads %j', (text, expected) => {
    expect(parseClamdReply(text)).toEqual(expected);
  });
});

describe('createScanner', () => {
  it('reports every file as not scanned when no scanner is configured, and says why', async () => {
    const { logger, lines } = captureLogs();
    const scan = createScanner(undefined, logger);
    await expect(scan(chunksOf('%PDF-'))).resolves.toEqual({
      verdict: 'failed',
      problem: 'not_configured',
    });
    expect(lines.join('')).toContain('CLAMAV_HOST');
  });
});
