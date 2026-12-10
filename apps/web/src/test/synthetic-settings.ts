import type {
  BillingInvoiceDetail,
  BillingInvoiceSummary,
  BillingOverview,
  BillingPlanChange,
  OrganisationDataRequest,
  RetentionSchedule,
  SecuritySettings,
  SupportRequest,
} from '@aos/shared';

/*
  Synthetic records for the billing, security and data settings screens
  (Release 1, area 11). Invented names and numbers, IDs in the API's 24-hex
  form, and nothing that could be a real organisation's.
*/

export const INVOICE_ID = '0000000000000000000f0001';
export const PLAN_CHANGE_ID = '0000000000000000000f0002';
export const SUPPORT_REQUEST_ID = '0000000000000000000f0003';
export const EXPORT_REQUEST_ID = '0000000000000000000f0004';
export const DELETION_REQUEST_ID = '0000000000000000000f0005';
export const SYNTHETIC_CHECKOUT_URL = 'https://checkout.synthetic.invalid/session/synthetic';

export const BILLING_OVERVIEW: BillingOverview = {
  plan: {
    code: 'synthetic-standard',
    name: 'Synthetic Standard',
    priceMinorUnits: 1_500_000,
    currency: 'NPR',
    interval: 'month',
    includedSeats: 10,
    includedFilesPerMonth: null,
  },
  subscription: {
    planCode: 'synthetic-standard',
    planName: 'Synthetic Standard',
    status: 'active',
    billingRail: 'npr',
    currency: 'NPR',
    effectiveFrom: '2026-11-01T00:00:00.000Z',
    nextBillingDate: '2027-01-01T00:00:00.000Z',
    pendingPlanCode: null,
    pendingPlanName: null,
    customPriceMinorUnits: null,
    customPriceEndsAt: null,
    trialEndsAt: null,
    pilotEndsAt: null,
  },
  usage: { activeMembers: 4, openBranches: 2 },
  billingRail: 'npr',
  cardPaymentAvailable: false,
  vat: { rateBasisPoints: 1300, packCode: 'np', packVersion: '0.2.0' },
  dodo: null,
};

/** The same organisation paying by card through Dodo. */
export const DODO_OVERVIEW: BillingOverview = {
  ...BILLING_OVERVIEW,
  subscription: BILLING_OVERVIEW.subscription
    ? { ...BILLING_OVERVIEW.subscription, billingRail: 'dodo' }
    : null,
  billingRail: 'dodo',
  cardPaymentAvailable: true,
  vat: null,
  dodo: { status: 'active', nextBillingDate: '2027-01-01T00:00:00.000Z', lastPaymentStatus: null },
};

/** On the card rail while card payment is switched off for Admissions OS. */
export const DODO_OFF_OVERVIEW: BillingOverview = { ...DODO_OVERVIEW, cardPaymentAvailable: false };

export const NO_PLAN_OVERVIEW: BillingOverview = {
  plan: null,
  subscription: null,
  usage: { activeMembers: 1, openBranches: 1 },
  billingRail: null,
  cardPaymentAvailable: false,
  vat: null,
  dodo: null,
};

export const INVOICE_SUMMARY: BillingInvoiceSummary = {
  id: INVOICE_ID,
  status: 'issued',
  number: 'AOS-2083/84-000001',
  fiscalYearLabel: '2083/84',
  currency: 'NPR',
  periodStart: '2026-12-01',
  periodEnd: '2026-12-31',
  subtotalMinor: 3_000_000,
  vatMinor: 390_000,
  totalMinor: 3_390_000,
  creditedMinor: 0,
  receivedMinor: 1_000_000,
  outstandingMinor: 2_390_000,
  paymentStatus: 'part_paid',
  issuedAt: '2026-12-01T05:00:00.000Z',
};

export const INVOICE_DETAIL: BillingInvoiceDetail = {
  ...INVOICE_SUMMARY,
  lines: [
    {
      description: 'Synthetic Standard, 2 branches',
      quantity: 2,
      unitAmountMinor: 1_500_000,
      amountMinor: 3_000_000,
      vatMinor: 390_000,
    },
  ],
  vatRateBasisPoints: 1300,
  vatPackCode: 'np',
  vatPackVersion: '0.2.0',
  seller: {
    name: 'Synthetic Seller, not a real invoice',
    panNumber: 'SYNTHETIC-PAN-000',
    address: 'Synthetic Street',
  },
  buyer: { name: 'Synthetic Consultancy', panNumber: null, address: 'Synthetic Town' },
  sellerBank: null,
  dueOn: null,
  paidAt: null,
  coveredByPayments: false,
  payments: [
    {
      id: '0000000000000000000f0006',
      amountMinor: 1_000_000,
      currency: 'NPR',
      receivedOn: '2026-12-05',
      bankReference: 'SYNTHETIC-REF-001',
      bankName: 'Synthetic Bank',
      recordedAt: '2026-12-05T06:00:00.000Z',
    },
  ],
  creditNotes: [],
};

export const PLAN_CHANGE: BillingPlanChange = {
  id: PLAN_CHANGE_ID,
  kind: 'plan',
  fromPlanCode: 'synthetic-starter',
  fromPlanName: 'Synthetic Starter',
  toPlanCode: 'synthetic-standard',
  toPlanName: 'Synthetic Standard',
  effect: 'now',
  effectiveFrom: '2026-11-01T00:00:00.000Z',
  customPriceMinorUnits: null,
  customPriceEndsAt: null,
  pilotEndsAt: null,
  at: '2026-11-01T00:00:00.000Z',
  changedBy: 'admissions_os_support',
};

export const SECURITY_SETTINGS: SecuritySettings = {
  twoFactorRequired: true,
  staffIdleTimeoutHours: 12,
  defaultStaffIdleTimeoutHours: 12,
  allowedEmailDomains: ['synthetic.invalid'],
  openStudentDataRequests: 2,
  openOrganisationDataRequests: 1,
};

export function supportRequest(overrides: Partial<SupportRequest> = {}): SupportRequest {
  return {
    id: SUPPORT_REQUEST_ID,
    reason: 'Synthetic reason: the owner asked why a checklist is empty.',
    durationMinutes: 90,
    requestedAt: '2026-12-10T04:00:00.000Z',
    state: 'requested',
    decidedBy: null,
    decidedAt: null,
    accessEndsAt: null,
    endedAt: null,
    endedBy: null,
    ...overrides,
  };
}

export function exportRequest(
  overrides: Partial<OrganisationDataRequest> = {},
): OrganisationDataRequest {
  return {
    id: EXPORT_REQUEST_ID,
    kind: 'export',
    status: 'ready',
    requestedBy: { id: 'u-owner', name: 'Synthetic Owner' },
    requestedAt: '2026-12-09T04:00:00.000Z',
    dueAt: '2027-01-08T04:00:00.000Z',
    overdue: false,
    exportFile: {
      bytes: 5_242_880,
      readyAt: '2026-12-09T04:10:00.000Z',
      expiresAt: '2026-12-16T04:10:00.000Z',
    },
    includesSealedValues: false,
    failureCode: null,
    withdrawnAt: null,
    ...overrides,
  };
}

export function deletionRequest(
  overrides: Partial<OrganisationDataRequest> = {},
): OrganisationDataRequest {
  return {
    id: DELETION_REQUEST_ID,
    kind: 'deletion',
    status: 'requested',
    requestedBy: { id: 'u-owner', name: 'Synthetic Owner' },
    requestedAt: '2026-12-09T04:00:00.000Z',
    dueAt: '2027-01-08T04:00:00.000Z',
    overdue: false,
    exportFile: null,
    includesSealedValues: false,
    failureCode: null,
    withdrawnAt: null,
    ...overrides,
  };
}

export const RETENTION: RetentionSchedule = {
  source: 'Synthetic source, as of 10 December 2026.',
  enforced: false,
  editable: false,
  rows: [{ record: 'Synthetic records', keep: '7 years', then: 'Delete' }],
};
