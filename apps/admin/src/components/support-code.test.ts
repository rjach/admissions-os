import { SUPPORT_HANDOFF_CODE_SECONDS } from '@aos/shared';
import { describe, expect, it } from 'vitest';
import { codeDeadline, formatCountdown, isSignInAddress } from './support-code';

describe('codeDeadline', () => {
  const receivedAt = Date.parse('2026-12-10T08:00:00.000Z');

  it('uses the API’s expiry when it is within two minutes', () => {
    expect(codeDeadline('2026-12-10T08:01:30.000Z', receivedAt)).toBe(receivedAt + 90_000);
  });

  it('never counts longer than the shared code lifetime, whatever the clocks say', () => {
    expect(codeDeadline('2026-12-10T08:10:00.000Z', receivedAt)).toBe(
      receivedAt + SUPPORT_HANDOFF_CODE_SECONDS * 1000,
    );
  });

  it('treats an expiry already past as run out', () => {
    expect(codeDeadline('2026-12-10T07:59:00.000Z', receivedAt)).toBe(receivedAt);
  });
});

describe('formatCountdown', () => {
  it.each([
    [120_000, '2:00'],
    [61_000, '1:01'],
    [500, '0:01'],
    [0, '0:00'],
    [-5_000, '0:00'],
  ])('writes %i ms as %s', (ms, text) => {
    expect(formatCountdown(ms)).toBe(text);
  });
});

describe('isSignInAddress', () => {
  it.each([
    ['https://app.synthetic.invalid/support/sign-in', true],
    ['http://localhost:5173/support/sign-in', true],
    ['javascript:alert(1)', false],
    ['/support/sign-in', false],
  ])('offers %s as a link: %s', (address, offered) => {
    expect(isSignInAddress(address)).toBe(offered);
  });
});
