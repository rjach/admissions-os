import { describe, expect, it } from 'vitest';
import { AGREEMENT_STATUSES, AGREEMENT_TRANSITIONS, canMoveAgreement } from './agreements';
import {
  CHECKLIST_ITEM_STATUSES,
  CHECKLIST_ITEM_TRANSITIONS,
  canMoveChecklistItem,
  ReviewReasonBodySchema,
  type ChecklistItemStatus,
} from './documents';
import { gatesForMove } from './students';

function allowedMoves<TStatus extends string>(
  table: Readonly<Record<TStatus, readonly TStatus[]>>,
): [TStatus, TStatus][] {
  return (Object.keys(table) as TStatus[]).flatMap((from) =>
    table[from].map((to): [TStatus, TStatus] => [from, to]),
  );
}

describe('checklist item transitions', () => {
  it('has a row for every status', () => {
    expect(Object.keys(CHECKLIST_ITEM_TRANSITIONS).sort()).toEqual(
      [...CHECKLIST_ITEM_STATUSES].sort(),
    );
  });

  it.each(allowedMoves(CHECKLIST_ITEM_TRANSITIONS))('allows %s -> %s', (from, to) => {
    expect(canMoveChecklistItem(from, to)).toBe(true);
  });

  it.each<[ChecklistItemStatus, ChecklistItemStatus]>([
    ['missing', 'approved'],
    ['missing', 'in_review'],
    ['not_applicable', 'uploaded'],
    ['not_applicable', 'approved'],
    ['approved', 'not_applicable'],
    ['in_review', 'not_applicable'],
  ])('refuses %s -> %s', (from, to) => {
    expect(canMoveChecklistItem(from, to)).toBe(false);
  });

  it('lets a new upload supersede a file in every status except not applicable', () => {
    const accepting = CHECKLIST_ITEM_STATUSES.filter((status) =>
      canMoveChecklistItem(status, 'uploaded'),
    );
    expect(accepting).toEqual(['missing', 'uploaded', 'in_review', 'approved', 'returned']);
  });
});

describe('agreement transitions', () => {
  it('has a row for every status', () => {
    expect(Object.keys(AGREEMENT_TRANSITIONS).sort()).toEqual([...AGREEMENT_STATUSES].sort());
  });

  it.each(allowedMoves(AGREEMENT_TRANSITIONS))('allows %s -> %s', (from, to) => {
    expect(canMoveAgreement(from, to)).toBe(true);
  });

  it.each(AGREEMENT_STATUSES)('never changes a signed agreement into %s', (to) => {
    expect(canMoveAgreement('signed', to)).toBe(false);
  });

  it('never revives a void agreement', () => {
    expect(canMoveAgreement('void', 'signed')).toBe(false);
  });
});

describe('student stage gates', () => {
  it('gates leaving onboarding on current consent and a signed agreement', () => {
    expect(gatesForMove('onboarding', 'documents')).toEqual([
      'current_consent',
      'signed_agreement',
    ]);
  });

  it('gates applications on the agreement and the file approval', () => {
    expect(gatesForMove('documents', 'applications')).toEqual([
      'signed_agreement',
      'file_approval',
    ]);
  });

  it('gates the visa stage on a CoE issued for an application', () => {
    expect(gatesForMove('enrolment', 'visa')).toEqual(['coe_issued']);
  });

  it.each([
    ['documents', 'onboarding'],
    ['visa', 'applications'],
    ['onboarding', 'withdrawn'],
    ['applications', 'enrolment'],
  ] as const)('does not gate %s -> %s', (from, to) => {
    expect(gatesForMove(from, to)).toEqual([]);
  });
});

describe('review reasons', () => {
  it.each([
    ['too short', 'ab'],
    ['blank', '    '],
    ['too long', 'x'.repeat(1001)],
  ])('refuses a reason that is %s', (_label, reason) => {
    expect(ReviewReasonBodySchema.safeParse({ reason }).success).toBe(false);
  });

  it('trims a reason', () => {
    expect(ReviewReasonBodySchema.parse({ reason: '  Page 2 is missing  ' })).toEqual({
      reason: 'Page 2 is missing',
    });
  });
});
