/** Invented records for screen tests. No real person, consultancy or address. */

export const ORG_ID = 'b00000000000000000000001';
export const STAFF_ID = 'a00000000000000000000002';

export const tenantSummary = {
  id: ORG_ID,
  name: 'Synthetic Consultancy',
  countryCode: 'NP',
  planCode: 'np-office-monthly',
  subscriptionStatus: 'pilot',
  branchCount: 1,
  activeMemberCount: 3,
  createdAt: '2026-11-01T00:00:00.000Z',
};

export const page = <T>(items: T[], nextCursor: string | null = null) => ({ items, nextCursor });

export const plans = {
  items: [
    {
      code: 'np-office-monthly',
      name: 'Office',
      priceMinorUnits: 1200000,
      currency: 'NPR',
      interval: 'month',
      includedSeats: 5,
      includedFilesPerMonth: 100,
      sourceNote: 'Draft price',
      active: true,
    },
    {
      code: 'np-growth-monthly',
      name: 'Growth',
      priceMinorUnits: 2400000,
      currency: 'NPR',
      interval: 'month',
      includedSeats: 10,
      includedFilesPerMonth: 250,
      sourceNote: 'Draft price',
      active: true,
    },
    {
      code: 'intl-office-monthly',
      name: 'Office (USD)',
      priceMinorUnits: 19900,
      currency: 'USD',
      interval: 'month',
      includedSeats: 5,
      includedFilesPerMonth: 100,
      sourceNote: 'Draft price',
      active: true,
    },
  ],
};

export const tenantDetail = {
  organisation: {
    id: ORG_ID,
    name: 'Synthetic Consultancy',
    countryCode: 'NP',
    status: 'active',
    createdAt: '2026-11-01T00:00:00.000Z',
  },
  owner: { name: 'Synthetic Owner', email: 'owner@synthetic.invalid', status: 'active' },
  branches: [{ id: 'c00000000000000000000001', name: 'Main branch' }],
  activeMemberCount: 3,
  subscription: {
    planCode: 'np-office-monthly',
    planName: 'Synthetic Office',
    status: 'pilot',
    billingRail: 'npr',
    currency: 'NPR',
    effectiveFrom: '2026-11-01T00:00:00.000Z',
    nextBillingDate: '2027-01-31T00:00:00.000Z',
    pendingPlanCode: null,
    pendingPlanName: null,
    customPriceMinorUnits: null,
    customPriceEndsAt: null,
    trialEndsAt: null,
    pilotEndsAt: '2027-01-31T00:00:00.000Z',
  },
  planChanges: [
    {
      id: 'd00000000000000000000001',
      kind: 'initial',
      fromPlanCode: null,
      fromPlanName: null,
      toPlanCode: 'np-office-monthly',
      toPlanName: 'Synthetic Office',
      effect: 'now',
      effectiveFrom: '2026-11-01T00:00:00.000Z',
      customPriceMinorUnits: null,
      customPriceEndsAt: null,
      pilotEndsAt: '2027-01-31T00:00:00.000Z',
      reason: 'Signed pilot agreement',
      changedByStaffId: STAFF_ID,
      at: '2026-11-01T00:00:00.000Z',
    },
  ],
  flags: [],
  adminActions: [],
};

export const flag = {
  id: 'e00000000000000000000001',
  key: 'ai.document_extraction',
  scope: 'global',
  organisationId: null,
  enabled: true,
  updatedAt: '2026-11-02T00:00:00.000Z',
};

export const staffMember = {
  id: STAFF_ID,
  name: 'Synthetic Support',
  email: 'support@synthetic.invalid',
  roles: ['support'],
  status: 'active',
  twoFactorEnabled: true,
  createdAt: '2026-11-01T00:00:00.000Z',
};

export const auditEvent = {
  id: 'f00000000000000000000001',
  staffId: STAFF_ID,
  action: 'plan.change',
  targetType: 'organisation',
  targetId: ORG_ID,
  reason: 'Upgrade agreed by phone',
  occurredAt: '2026-11-03T00:00:00.000Z',
};

// ---------- Billing ----------

export const INVOICE_ID = 'f10000000000000000000001';

export const tenantBilling = {
  organisationId: ORG_ID,
  subscription: tenantDetail.subscription,
  dodo: null,
  dodoMismatch: false,
  dodoMismatchReasons: [],
};

export const dodoTenantBilling = {
  ...tenantBilling,
  subscription: { ...tenantDetail.subscription, billingRail: 'dodo', currency: 'USD' },
  dodo: {
    subscriptionId: 'sub_synthetic_1',
    status: 'active',
    productId: 'pdt_synthetic_other',
    quantity: 1,
    amountMinor: 19900,
    currency: 'USD',
    nextBillingDate: '2027-01-31T00:00:00.000Z',
    lastEventAt: '2026-12-01T00:00:00.000Z',
    lastPaymentStatus: 'succeeded',
    lastPaymentAt: '2026-12-01T00:00:00.000Z',
  },
  dodoMismatch: true,
  dodoMismatchReasons: ['plan'],
};

const syntheticSeller = {
  name: 'Synthetic Seller (not a real invoice)',
  panNumber: 'SYNTHETIC-PAN-000',
  address: 'Synthetic address',
};

export const issuedInvoiceSummary = {
  id: INVOICE_ID,
  status: 'issued',
  number: 'AOS-2083/84-000001',
  fiscalYearLabel: '2083/84',
  currency: 'NPR',
  periodStart: '2026-12-01',
  periodEnd: '2026-12-31',
  subtotalMinor: 1_200_000,
  vatMinor: 156_000,
  totalMinor: 1_356_000,
  creditedMinor: 0,
  receivedMinor: 0,
  outstandingMinor: 1_356_000,
  paymentStatus: 'unpaid',
  issuedAt: '2026-12-02T00:00:00.000Z',
  organisationId: ORG_ID,
  organisationName: 'Synthetic Consultancy',
};

export const issuedInvoice = {
  ...issuedInvoiceSummary,
  lines: [
    {
      description: 'Office, per branch, 2026-12-01 to 2026-12-31',
      quantity: 1,
      unitAmountMinor: 1_200_000,
      amountMinor: 1_200_000,
      vatMinor: 156_000,
    },
  ],
  vatRateBasisPoints: 1300,
  vatPackCode: 'np',
  vatPackVersion: '0.2.0',
  seller: syntheticSeller,
  buyer: { name: 'Synthetic Consultancy', panNumber: null, address: 'Main branch address' },
  sellerBank: null,
  dueOn: null,
  issueWarnings: [],
  paidAt: null,
  coveredByPayments: false,
  payments: [],
  creditNotes: [],
  draftedByStaffId: STAFF_ID,
  issuedByStaffId: STAFF_ID,
  paidByStaffId: null,
};

export const draftInvoice = {
  ...issuedInvoice,
  status: 'draft',
  number: null,
  fiscalYearLabel: null,
  issuedAt: null,
  seller: null,
  buyer: null,
  issuedByStaffId: null,
};

export const fiscalYears = {
  items: [
    { kind: 'invoice', fiscalYearLabel: '2083/84', nextNumber: 2, current: true },
    { kind: 'credit_note', fiscalYearLabel: '2083/84', nextNumber: 1, current: true },
  ],
};

// ---------- Support access and data requests ----------

export const SUPPORT_REQUEST_ID = 'f20000000000000000000001';

export const supportRequest = {
  id: SUPPORT_REQUEST_ID,
  organisationId: ORG_ID,
  reason: 'Owner asked why a checklist item is missing',
  durationMinutes: 60,
  requestedByStaffId: 'a00000000000000000000001',
  requestedAt: '2026-12-10T08:00:00.000Z',
  state: 'requested',
  decidedAt: null,
  accessEndsAt: null,
  endedAt: null,
  endedBy: null,
};

export const activeSupportRequest = {
  ...supportRequest,
  state: 'active',
  decidedAt: '2026-12-10T08:05:00.000Z',
  accessEndsAt: '2026-12-10T09:05:00.000Z',
};

export const dataRequest = {
  id: 'f30000000000000000000001',
  organisationId: ORG_ID,
  organisationName: 'Synthetic Consultancy',
  kind: 'deletion',
  status: 'requested',
  requestedAt: '2026-11-01T00:00:00.000Z',
  dueAt: '2026-12-01T00:00:00.000Z',
  overdue: true,
};
