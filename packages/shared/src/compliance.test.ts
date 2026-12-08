import { describe, expect, it } from 'vitest';
import {
  complianceDateStatus,
  CreateReportBodySchema,
  CreateGrievanceBodySchema,
  daysFromTo,
  dueLicenceReminder,
  GRIEVANCE_STATUS_MACHINE,
  GRIEVANCE_STATUSES,
  QualificationBodySchema,
  RecordDepositBodySchema,
  RecordLicenceBodySchema,
  ReportPeriodQuerySchema,
  type ComplianceDateStatus,
  type GrievanceStatus,
  type LicenceReminderThreshold,
} from './compliance';
import { ROLES, type Role } from './permissions';
import { canMoveStage } from './stage-machine';

const TODAY = '2026-12-07';

/** The date `days` after TODAY. */
function inDays(days: number): string {
  return new Date(Date.parse(`${TODAY}T00:00:00.000Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

describe('daysFromTo', () => {
  it.each([
    ['2026-12-07', '2026-12-07', 0],
    ['2026-12-07', '2026-12-08', 1],
    ['2026-12-08', '2026-12-07', -1],
    ['2026-12-31', '2027-01-01', 1],
    ['2028-02-28', '2028-03-01', 2],
    ['2027-02-28', '2027-03-01', 1],
  ])('from %s to %s is %i days', (from, to, days) => {
    expect(daysFromTo(from, to)).toBe(days);
  });
});

describe('complianceDateStatus', () => {
  it('is missing without a record', () => {
    expect(complianceDateStatus(null, TODAY)).toBe('missing');
  });

  it('is valid for a record with no expiry date', () => {
    expect(complianceDateStatus({ expiresOn: null }, TODAY)).toBe('valid');
  });

  it.each<[number, ComplianceDateStatus]>([
    [365, 'valid'],
    [91, 'valid'],
    [90, 'expiring'],
    [30, 'expiring'],
    [1, 'expiring'],
    [0, 'expiring'],
    [-1, 'expired'],
    [-400, 'expired'],
  ])('with %i days to expiry is %s', (days, status) => {
    expect(complianceDateStatus({ expiresOn: inDays(days) }, TODAY)).toBe(status);
  });
});

describe('dueLicenceReminder', () => {
  it.each<[number, LicenceReminderThreshold | null]>([
    [200, null],
    [91, null],
    [90, 'days_90'],
    [61, 'days_90'],
    [60, 'days_60'],
    [31, 'days_60'],
    [30, 'days_30'],
    [1, 'days_30'],
    [0, 'on_expiry'],
    [-10, 'on_expiry'],
  ])('with %i days to expiry is %s', (days, threshold) => {
    expect(dueLicenceReminder(inDays(days), TODAY)).toBe(threshold);
  });
});

describe('grievance status machine', () => {
  const allowed: [GrievanceStatus, GrievanceStatus][] = [
    ['open', 'in_progress'],
    ['open', 'resolved'],
    ['open', 'closed'],
    ['in_progress', 'resolved'],
    ['in_progress', 'closed'],
    ['resolved', 'in_progress'],
    ['resolved', 'closed'],
  ];

  it('has a row for every status', () => {
    expect(Object.keys(GRIEVANCE_STATUS_MACHINE).sort()).toEqual([...GRIEVANCE_STATUSES].sort());
  });

  it.each(allowed)('lets a manager move %s -> %s', (from, to) => {
    expect(canMoveStage(GRIEVANCE_STATUS_MACHINE, from, to, 'owner')).toBe(true);
    expect(canMoveStage(GRIEVANCE_STATUS_MACHINE, from, to, 'branch_manager')).toBe(true);
  });

  const others: Role[] = ROLES.filter((role) => role !== 'owner' && role !== 'branch_manager');
  it.each(others)('lets %s make no move', (role) => {
    for (const [from, to] of allowed) {
      expect(canMoveStage(GRIEVANCE_STATUS_MACHINE, from, to, role)).toBe(false);
    }
  });

  it.each<[GrievanceStatus, GrievanceStatus]>([
    ['closed', 'open'],
    ['closed', 'in_progress'],
    ['in_progress', 'open'],
    ['resolved', 'open'],
  ])('refuses %s -> %s', (from, to) => {
    expect(canMoveStage(GRIEVANCE_STATUS_MACHINE, from, to, 'owner')).toBe(false);
  });
});

describe('input schemas', () => {
  it('refuses a licence that expires before it was issued', () => {
    const parsed = RecordLicenceBodySchema.safeParse({
      number: 'SYNTH-LIC-000',
      issuingBody: 'Synthetic ministry',
      issuedOn: '2026-12-07',
      expiresOn: '2026-12-07',
    });
    expect(parsed.success).toBe(false);
  });

  it('accepts a deposit with no expiry date', () => {
    const parsed = RecordDepositBodySchema.safeParse({
      form: 'cash_deposit',
      bank: 'Synthetic Bank',
      reference: 'SYNTH-DEP-000',
      amountMinor: 1,
      depositedOn: '2026-01-01',
    });
    expect(parsed.success).toBe(true);
  });

  it('refuses a degree with a training field', () => {
    const parsed = QualificationBodySchema.safeParse({
      kind: 'degree',
      name: 'Synthetic degree',
      institution: 'Synthetic university',
      year: 2020,
      completedOn: '2020-01-01',
    });
    expect(parsed.success).toBe(false);
  });

  it('refuses a complainant with both a student and a name', () => {
    const parsed = CreateGrievanceBodySchema.safeParse({
      receivedOn: TODAY,
      channel: 'phone',
      branchId: 'a'.repeat(24),
      complainant: { studentId: 'b'.repeat(24), name: 'Synthetic', contact: 'x' },
      summary: 'Synthetic complaint',
    });
    expect(parsed.success).toBe(false);
  });

  it.each([
    ['2026-01-01', '2026-12-31', true],
    ['2028-01-01', '2028-12-31', true],
    ['2026-01-01', '2027-01-01', true],
    ['2026-01-01', '2027-01-02', false],
    ['2026-02-01', '2026-01-31', false],
    ['2026-01-01', '2026-01-01', true],
  ])('a period from %s to %s is accepted: %s', (periodStart, periodEnd, accepted) => {
    expect(
      ReportPeriodQuerySchema.safeParse({ kind: 'annual', periodStart, periodEnd }).success,
    ).toBe(accepted);
  });

  it('refuses two income lines in one currency', () => {
    const line = { currency: 'AUD', receivedMinor: 1, outstandingMinor: 0 };
    const parsed = CreateReportBodySchema.safeParse({
      kind: 'quarterly',
      periodStart: '2026-10-01',
      periodEnd: '2026-12-31',
      income: [line, line],
    });
    expect(parsed.success).toBe(false);
  });
});
