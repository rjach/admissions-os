import { describe, expect, it } from 'vitest';
import * as z from 'zod/mini';
import {
  RequestSupportAccessBodySchema,
  SUPPORT_CODE_ALPHABET,
  SupportCodeSchema,
  supportAccessState,
} from './support-access';

const NOW = new Date('2026-12-09T10:00:00Z');

describe('supportAccessState', () => {
  it.each([
    ['requested', null, 'requested'],
    ['denied', null, 'denied'],
    ['ended', new Date(NOW.getTime() + 60_000), 'ended'],
    ['approved', new Date(NOW.getTime() + 1), 'active'],
    ['approved', NOW, 'expired'],
    ['approved', null, 'expired'],
  ] as const)('a %s request ending at %s is %s', (status, accessEndsAt, expected) => {
    expect(supportAccessState({ status, accessEndsAt }, NOW)).toBe(expected);
  });
});

describe('RequestSupportAccessBodySchema', () => {
  const reason = 'Owner asked why the checklist is empty';

  it.each([
    [15, true],
    [240, true],
    [14, false],
    [241, false],
    [30.5, false],
  ])('a length of %s minutes is accepted: %s', (durationMinutes, expected) => {
    expect(z.safeParse(RequestSupportAccessBodySchema, { reason, durationMinutes }).success).toBe(
      expected,
    );
  });

  it.each([
    ['nine char', false],
    ['ten chars!', true],
    ['x'.repeat(500), true],
    ['x'.repeat(501), false],
  ])('a reason of %s is accepted: %s', (text, expected) => {
    expect(
      z.safeParse(RequestSupportAccessBodySchema, { reason: text, durationMinutes: 30 }).success,
    ).toBe(expected);
  });

  it('refuses an organisation in the body', () => {
    const parsed = z.safeParse(RequestSupportAccessBodySchema, {
      reason,
      durationMinutes: 30,
      orgId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    });
    expect(parsed.success).toBe(false);
  });
});

describe('SupportCodeSchema', () => {
  it('accepts the code in lower case, with or without hyphens, and gives it in upper case', () => {
    expect(z.parse(SupportCodeSchema, ' abcd-efgh-jkmn ')).toBe('ABCD-EFGH-JKMN');
    expect(z.parse(SupportCodeSchema, 'ABCDEFGHJKMN')).toBe('ABCDEFGHJKMN');
  });

  it.each(['ABCD-EFGH-JKM0', 'ABCD-EFGH-JKMI', 'ABCD-EFGH', 'ABCD-EFGH-JKMN-PQRS'])(
    'refuses %s',
    (code) => {
      expect(z.safeParse(SupportCodeSchema, code).success).toBe(false);
    },
  );

  it('uses an alphabet without characters that are easy to confuse', () => {
    for (const confusable of ['0', '1', 'I', 'L', 'O']) {
      expect(SUPPORT_CODE_ALPHABET).not.toContain(confusable);
    }
    expect(new Set(SUPPORT_CODE_ALPHABET).size).toBe(SUPPORT_CODE_ALPHABET.length);
  });
});
