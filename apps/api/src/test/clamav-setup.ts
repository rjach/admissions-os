import { connect } from 'node:net';
import type { TestProject } from 'vitest/node';

const CLAMD_DEFAULT_PORT = 3310;
const PING_TIMEOUT_MS = 5000;

declare module 'vitest' {
  export interface ProvidedContext {
    clamdHost: string;
    clamdPort: number;
  }
}

/** Resolves when clamd answers PING with PONG; rejects with the reason otherwise. */
function ping(host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port });
    let answer = '';
    socket.setTimeout(PING_TIMEOUT_MS, () => {
      socket.destroy();
      reject(new Error('no answer to PING in time'));
    });
    socket.on('connect', () => socket.write('zPING\0'));
    socket.on('data', (data) => {
      answer += data.toString('latin1');
      if (!answer.includes('\0')) return;
      socket.end();
      if (answer.startsWith('PONG')) resolve();
      else reject(new Error('clamd answered PING with something other than PONG'));
    });
    socket.on('error', (error) => reject(error));
  });
}

/**
 * The scanner tests need a running clamd. They fail here, loudly, when it is
 * not configured or not reachable, instead of being skipped: a skipped scanner
 * test reads as a passing one.
 */
export default async function setup(project: TestProject): Promise<void> {
  const host = process.env.CLAMAV_HOST;
  if (!host) {
    throw new Error(
      'CLAMAV_HOST is not set. Start clamd with `docker compose --profile scan up -d clamav-local`, wait until it is healthy, then run with CLAMAV_HOST=127.0.0.1.',
    );
  }
  const port = Number(process.env.CLAMAV_PORT ?? CLAMD_DEFAULT_PORT);
  try {
    await ping(host, port);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown';
    throw new Error(
      `clamd at ${host}:${String(port)} is not reachable (${reason}). It can take several minutes to load signatures after it starts.`,
      { cause: error },
    );
  }
  project.provide('clamdHost', host);
  project.provide('clamdPort', port);
}
