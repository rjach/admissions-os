import { describe, expect, it, vi } from 'vitest';
import { captureLogs } from '../../test/log-capture';
import { createBreachCheck } from './breach-check';

// SHA-1 of "password" is 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8.
const BREACHED = 'password';
const PREFIX = '5BAA6';
const SUFFIX = '1E4C9B93F3F0682250B6CF8331B7EE68FD8';

function fakeFetch(body: string, status = 200) {
  return vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status }));
}

describe('createBreachCheck', () => {
  it('reports a password whose hash suffix is in the range', async () => {
    const fetchRange = fakeFetch(`0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n${SUFFIX}:3861493`);
    const check = createBreachCheck({
      enabled: true,
      fetch: fetchRange,
      logger: captureLogs().logger,
    });
    expect(await check(BREACHED)).toBe(true);
  });

  it('sends only the first five characters of the hash', async () => {
    const fetchRange = fakeFetch('');
    const check = createBreachCheck({
      enabled: true,
      fetch: fetchRange,
      logger: captureLogs().logger,
    });
    await check(BREACHED);
    expect(fetchRange).toHaveBeenCalledWith(
      `https://api.pwnedpasswords.com/range/${PREFIX}`,
      expect.objectContaining({ headers: { 'Add-Padding': 'true' } }),
    );
  });

  it('passes a password whose suffix is absent', async () => {
    const fetchRange = fakeFetch('0018A45C4D1DEF81644B54AB7F969B88D65:1');
    const check = createBreachCheck({
      enabled: true,
      fetch: fetchRange,
      logger: captureLogs().logger,
    });
    expect(await check(BREACHED)).toBe(false);
  });

  it('ignores padding rows with a count of zero', async () => {
    const fetchRange = fakeFetch(`${SUFFIX}:0`);
    const check = createBreachCheck({
      enabled: true,
      fetch: fetchRange,
      logger: captureLogs().logger,
    });
    expect(await check(BREACHED)).toBe(false);
  });

  it('allows the password and logs a warning without the value when the service fails', async () => {
    const logs = captureLogs();
    const fetchRange = vi.fn<typeof fetch>().mockRejectedValue(new Error('network down'));
    const check = createBreachCheck({ enabled: true, fetch: fetchRange, logger: logs.logger });
    expect(await check(BREACHED)).toBe(false);
    const output = logs.lines.join('\n');
    expect(output).toContain('breach check unavailable');
    expect(output).not.toContain(PREFIX);
    expect(output).not.toContain(BREACHED);
  });

  it('allows the password when the service answers with an error status', async () => {
    const check = createBreachCheck({
      enabled: true,
      fetch: fakeFetch(`${SUFFIX}:5`, 503),
      logger: captureLogs().logger,
    });
    expect(await check(BREACHED)).toBe(false);
  });

  it('does not call the service when switched off', async () => {
    const fetchRange = fakeFetch(`${SUFFIX}:5`);
    const check = createBreachCheck({
      enabled: false,
      fetch: fetchRange,
      logger: captureLogs().logger,
    });
    expect(await check(BREACHED)).toBe(false);
    expect(fetchRange).not.toHaveBeenCalled();
  });
});
