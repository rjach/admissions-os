import { Writable } from 'node:stream';
import type { Logger } from 'pino';
import { createLogger } from '../platform/logger';

export interface CapturedLogger {
  logger: Logger;
  /** Every line written so far, exactly as it would reach the log store. */
  lines: string[];
}

/**
 * The production logger, writing to memory instead of stdout, so a test can
 * search everything that would have been logged.
 */
export function captureLogs(level = 'trace'): CapturedLogger {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(chunk.toString('utf8'));
      done();
    },
  });
  return { logger: createLogger({ level, pretty: false }, destination), lines };
}
