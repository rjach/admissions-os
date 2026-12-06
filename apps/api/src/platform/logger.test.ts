import { describe, expect, it } from 'vitest';
import { createLogger, REDACTED } from './logger';

function captureLogs() {
  const lines: string[] = [];
  const logger = createLogger(
    { level: 'info', pretty: false },
    { write: (line: string) => void lines.push(line) },
  );
  return { logger, output: () => lines.join('\n') };
}

// Synthetic values in obviously invalid formats.
const SYNTHETIC_PASSPORT = 'SYNTHETIC-PASSPORT-000';
const SYNTHETIC_EMAIL = 'nobody@synthetic.invalid';

describe('logger redaction', () => {
  it('removes a sensitive field at the top level', () => {
    const { logger, output } = captureLogs();
    logger.info({ passportNumber: SYNTHETIC_PASSPORT }, 'checked');
    expect(output()).not.toContain(SYNTHETIC_PASSPORT);
    expect(output()).toContain(REDACTED);
  });

  it('removes a sensitive field inside an object', () => {
    const { logger, output } = captureLogs();
    logger.info({ student: { email: SYNTHETIC_EMAIL, id: 'abc' } }, 'loaded');
    expect(output()).not.toContain(SYNTHETIC_EMAIL);
    expect(output()).toContain('abc');
  });

  it('removes a sensitive field two levels down', () => {
    const { logger, output } = captureLogs();
    logger.info({ body: { student: { passportNumber: SYNTHETIC_PASSPORT } } }, 'received');
    expect(output()).not.toContain(SYNTHETIC_PASSPORT);
  });

  it.each(['text', 'summary', 'nextAction', 'title', 'phoneKey', 'passportNumberSealed'])(
    'removes the students-core field %s',
    (field) => {
      const { logger, output } = captureLogs();
      logger.info({ student: { [field]: SYNTHETIC_PASSPORT } }, 'changed');
      expect(output()).not.toContain(SYNTHETIC_PASSPORT);
    },
  );

  it('removes session headers', () => {
    const { logger, output } = captureLogs();
    logger.info({ req: { method: 'GET', url: '/x', id: '1', headers: { cookie: 'sid=abc123' } } });
    expect(output()).not.toContain('abc123');
  });

  it('logs the route pattern, never the path or query the client sent', () => {
    const { logger, output } = captureLogs();
    logger.info({
      req: {
        method: 'GET',
        url: '/students/synthetic-path-value?search=synthetic-name',
        id: '1',
        routeOptions: { url: '/students/:studentId' },
      },
    });
    expect(output()).toContain('/students/:studentId');
    expect(output()).not.toContain('synthetic-path-value');
    expect(output()).not.toContain('synthetic-name');
  });

  it('logs an unmatched route without its path', () => {
    const { logger, output } = captureLogs();
    logger.info({
      req: { method: 'GET', url: '/synthetic-path-value', id: '1', routeOptions: {} },
    });
    expect(output()).toContain('unmatched');
    expect(output()).not.toContain('synthetic-path-value');
  });
});
