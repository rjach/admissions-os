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
    status: 'pilot',
    billingRail: 'npr',
    currency: 'NPR',
    effectiveFrom: '2026-11-01T00:00:00.000Z',
    nextBillingDate: '2027-01-31T00:00:00.000Z',
    pendingPlanCode: null,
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
      toPlanCode: 'np-office-monthly',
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
