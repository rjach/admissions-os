import { describe, expect, it } from 'vitest';
import { clientAddress, FixedWindowRateLimiter } from './rate-limit';

function limiterAt(clock: { now: number }, overrides: { limit?: number; maxKeys?: number } = {}) {
  return new FixedWindowRateLimiter({
    limit: overrides.limit ?? 2,
    windowMs: 60_000,
    maxKeys: overrides.maxKeys ?? 100,
    now: () => clock.now,
  });
}

describe('FixedWindowRateLimiter', () => {
  it('allows requests up to the limit within a window', () => {
    const limiter = limiterAt({ now: 0 });
    expect(limiter.hit('a').allowed).toBe(true);
    expect(limiter.hit('a').allowed).toBe(true);
  });

  it('refuses the request after the limit and says when to retry', () => {
    const clock = { now: 0 };
    const limiter = limiterAt(clock);
    limiter.hit('a');
    limiter.hit('a');
    clock.now = 15_000;
    expect(limiter.hit('a')).toEqual({ allowed: false, retryAfterSeconds: 45 });
  });

  it('allows the key again once the window has passed', () => {
    const clock = { now: 0 };
    const limiter = limiterAt(clock);
    limiter.hit('a');
    limiter.hit('a');
    clock.now = 60_000;
    expect(limiter.hit('a').allowed).toBe(true);
  });

  it('counts each key separately', () => {
    const limiter = limiterAt({ now: 0 }, { limit: 1 });
    limiter.hit('a');
    expect(limiter.hit('b').allowed).toBe(true);
  });

  it('refuses a new key when it already holds the most keys and none has expired', () => {
    const limiter = limiterAt({ now: 0 }, { maxKeys: 2 });
    limiter.hit('a');
    limiter.hit('b');
    expect(limiter.hit('c').allowed).toBe(false);
  });

  it('makes room for a new key by dropping expired windows', () => {
    const clock = { now: 0 };
    const limiter = limiterAt(clock, { maxKeys: 2 });
    limiter.hit('a');
    limiter.hit('b');
    clock.now = 60_000;
    expect(limiter.hit('c').allowed).toBe(true);
  });
});

describe('clientAddress', () => {
  it.each([
    ['no trusted proxies', '203.0.113.9', 0, 'unknown'],
    ['no header', null, 1, 'unknown'],
    ['one trusted proxy', '198.51.100.1, 203.0.113.9', 1, '203.0.113.9'],
    ['two trusted proxies', '198.51.100.1, 203.0.113.9, 192.0.2.4', 2, '203.0.113.9'],
    ['fewer entries than trusted proxies', '203.0.113.9', 2, 'unknown'],
  ])('reads the address with %s', (_case, header, hops, expected) => {
    expect(clientAddress(header, hops)).toBe(expected);
  });
});
