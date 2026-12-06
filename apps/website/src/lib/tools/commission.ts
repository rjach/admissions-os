import { multiplyByTenThousandths } from './amounts';

const PERCENT = 100;

export interface CommissionInput {
  studentsEnrolled: number;
  /** Average first-year tuition, minor units. */
  averageTuitionMinor: number;
  /** Average commission rate in percent, held as ten-thousandths (15% is 150000). */
  ratePercentTenThousandths: number;
}

/**
 * The commission at stake in a year, from the owner's own numbers. It is not an estimate of
 * what is missing: we have no data on how much commission goes unclaimed.
 *
 * @returns minor units in the tuition's currency
 */
export function commissionAtStake(input: CommissionInput): number {
  const tuitionTotal = input.studentsEnrolled * input.averageTuitionMinor;
  return multiplyByTenThousandths(tuitionTotal, input.ratePercentTenThousandths / PERCENT);
}

export const LEAK_AREAS = [
  {
    id: 'deferrals',
    label: 'Deferrals',
    whereToLook:
      'Students who deferred to a later intake. Check that each one has a claim in the intake they started.',
  },
  {
    id: 'withdrawals',
    label: 'Withdrawals and course changes',
    whereToLook:
      'Students who changed course or institution. Check which institution now owes the claim, if any.',
  },
  {
    id: 'continuing',
    label: 'Continuing-year instalments',
    whereToLook:
      'Agreements that pay commission in later years. List students in their second year and beyond.',
  },
  {
    id: 'scholarships',
    label: 'Scholarships and fee discounts',
    whereToLook:
      'Commission is often paid on tuition actually paid. Check the base each claim used after a scholarship.',
  },
  {
    id: 'short_payments',
    label: 'Short payments',
    whereToLook:
      'Compare each remittance line with the claim line. A payment below the claim is easy to miss.',
  },
] as const;

export type LeakAreaId = (typeof LEAK_AREAS)[number]['id'];

/**
 * @param tracked - the areas the office already tracks
 * @returns the areas it does not, in a fixed order
 */
export function untrackedAreas(tracked: ReadonlySet<LeakAreaId>): (typeof LEAK_AREAS)[number][] {
  return LEAK_AREAS.filter((area) => !tracked.has(area.id));
}
