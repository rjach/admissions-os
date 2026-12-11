import type {
  PLAN_CHANGE_EFFECTS,
  PLAN_CHANGE_KINDS,
  PLAN_INTERVALS,
  PlatformPaymentStatus,
  SUBSCRIPTION_STATUSES,
} from '@aos/shared';

/*
  How billing codes from the API are named on screen. Whole phrases, so each
  can be translated as one.
*/

type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

export const SUBSCRIPTION_STATUS_LABELS: Record<(typeof SUBSCRIPTION_STATUSES)[number], string> = {
  trial: 'Trial',
  pilot: 'Pilot',
  active: 'Active',
};

export const PLAN_INTERVAL_LABELS: Record<(typeof PLAN_INTERVALS)[number], string> = {
  month: 'per branch, per month, before VAT',
  year: 'per branch, per year, before VAT',
};

export const PLAN_CHANGE_KIND_LABELS: Record<(typeof PLAN_CHANGE_KINDS)[number], string> = {
  initial: 'Plan set up',
  plan: 'Plan changed',
  custom_price: 'Custom price set',
  pilot_extension: 'Pilot extended',
};

export const PLAN_CHANGE_EFFECT_LABELS: Record<(typeof PLAN_CHANGE_EFFECTS)[number], string> = {
  now: 'Took effect at once',
  next_billing_date: 'Takes effect on the next billing date',
};

export const PAYMENT_STATUS_LABELS: Record<PlatformPaymentStatus, string> = {
  unpaid: 'Unpaid',
  part_paid: 'Part paid',
  paid: 'Paid',
};

export const PAYMENT_STATUS_TONES: Record<PlatformPaymentStatus, BadgeTone> = {
  unpaid: 'warning',
  part_paid: 'primary',
  paid: 'success',
};

/** Who changed a plan, as the organisation sees it: never one of our staff by name. */
export const CHANGED_BY_SUPPORT = 'Changed by Admissions OS support';
