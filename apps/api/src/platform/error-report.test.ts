import { describe, expect, it } from 'vitest';
import { findSyntheticData, SYNTHETIC } from '../test/synthetic';
import { captureLogs } from '../test/log-capture';
import {
  createErrorReporter,
  reportUnexpectedError,
  scrubError,
  type ScrubbedError,
} from './error-report';

const passport = SYNTHETIC.passportNumber;

class SyntheticDriverError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly meta: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

describe('scrubError', () => {
  it('keeps the class, the frames and a fingerprint, and drops the message', () => {
    const scrubbed = scrubError(new TypeError(`No student with passport ${passport}`));
    expect(scrubbed.kind).toBe('TypeError');
    expect(scrubbed.frames.length).toBeGreaterThan(0);
    expect(scrubbed.frames[0]).toMatch(/^at .+:\d+:\d+\)?$/);
    expect(scrubbed.fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(findSyntheticData(JSON.stringify(scrubbed))).toBeUndefined();
  });

  it('names a subclass by its constructor and keeps no own property', () => {
    const scrubbed = scrubError(
      new SyntheticDriverError('Unique failed', 'P2002', { value: passport }),
    );
    expect(scrubbed.kind).toBe('SyntheticDriverError');
    expect(scrubbed.code).toBe('P2002');
    expect(JSON.stringify(scrubbed)).not.toContain('meta');
    expect(findSyntheticData(JSON.stringify(scrubbed))).toBeUndefined();
  });

  it.each(['P2002', 'ERR_INVALID_ARG_TYPE', 'ECONNREFUSED', 'FST_ERR_CTP_EMPTY_JSON_BODY'])(
    'keeps the known code %s',
    (code) => {
      expect(scrubError(new SyntheticDriverError('x', code)).code).toBe(code);
    },
  );

  it.each([passport, 'PA1234567', 'E1234567', 'p2002', 'P20021'])(
    'drops a code that could hold a value: %s',
    (code) => {
      expect(scrubError(new SyntheticDriverError('x', code)).code).toBeUndefined();
    },
  );

  it('drops a message line that only looks like a stack frame', () => {
    const forged = new Error(`first line\n    at ${passport} (/srv/app.js:1:1)`);
    expect(findSyntheticData(JSON.stringify(scrubError(forged)))).toBeUndefined();
  });

  it('drops a stack path outside the code roots even if it contains private data', () => {
    const forged = new Error('synthetic');
    forged.stack = `Error: synthetic\n    at handler (/tmp/${passport}.js:1:1)`;
    expect(scrubError(forged).frames).toEqual([]);
  });

  it('scrubs the cause chain and stops after three causes', () => {
    let error: unknown = new Error(`deepest ${passport}`);
    for (let level = 0; level < 5; level += 1) {
      error = new Error(`level ${String(level)} ${passport}`, { cause: error });
    }
    const scrubbed = scrubError(error);
    expect(findSyntheticData(JSON.stringify(scrubbed))).toBeUndefined();
    let depth = 0;
    for (let current = scrubbed.causes?.[0]; current; current = current.causes?.[0]) depth += 1;
    expect(depth).toBe(3);
  });

  it('reduces a thrown value that is not an Error to its kind', () => {
    const { fingerprint, ...rest } = scrubError(passport);
    expect(rest).toEqual({ kind: 'Error', frames: [] });
    expect(fingerprint).toMatch(/^[0-9a-f]{16}$/);
  });

  it('gives the same bug the same fingerprint whatever its message says', () => {
    const fail = (message: string) => new SyntheticDriverError(message, 'P2002');
    const fingerprints = ['one', 'two'].map((message) => scrubError(fail(message)).fingerprint);
    expect(fingerprints[0]).toBe(fingerprints[1]);
  });
});

describe('reportUnexpectedError', () => {
  it('logs the scrubbed error with the route pattern at error level', async () => {
    const logs = captureLogs('trace');
    await reportUnexpectedError(logs.logger, new Error(passport), {
      route: '/students/:studentId',
    });
    const [line] = logs.lines;
    expect(line).toBeDefined();
    const entry = JSON.parse(line ?? '{}') as { level: number; msg: string; route: string };
    expect(entry).toMatchObject({
      level: 50,
      msg: 'unhandled error',
      route: '/students/:studentId',
    });
    expect(findSyntheticData(line ?? '')).toBeUndefined();
  });
});

describe('createErrorReporter', () => {
  it('logs the report and gives every sink the same scrubbed report', async () => {
    const logs = captureLogs('trace');
    const received: ScrubbedError[][] = [[], []];
    const report = createErrorReporter(
      received.map((bucket) => (fault: ScrubbedError) => {
        bucket.push(fault);
        return Promise.resolve();
      }),
    );

    await report(logs.logger, new Error(passport), { route: '/students' });

    expect(logs.lines).toHaveLength(1);
    expect(received[0]).toHaveLength(1);
    expect(received[1]).toEqual(received[0]);
    expect(findSyntheticData(JSON.stringify(received))).toBeUndefined();
  });
});
