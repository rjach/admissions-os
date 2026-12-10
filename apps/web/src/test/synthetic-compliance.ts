import { ok } from './fake-api';
import { BRANCH_ID, COUNSELLOR_ID, LOOKUPS, page, STUDENT_ID } from './synthetic-records';

/*
  Synthetic compliance records for screen tests. Invented names and numbers
  that cannot be real (personal-data.md, "Test data").
*/

export const LICENCE_ID = '00000000000000000000a701';
export const DEPOSIT_ID = '00000000000000000000a702';
export const QUALIFICATION_ID = '00000000000000000000a703';
export const GRIEVANCE_ID = '00000000000000000000a704';
export const REPORT_ID = '00000000000000000000a705';
export const COMPLIANCE_DOCUMENT_ID = '00000000000000000000a706';
export const OWNER_MEMBER_ID = '00000000000000000000c009';

export const OWNER_REF = { id: OWNER_MEMBER_ID, name: 'Synthetic Owner' };
export const BRANCH_REF = { id: BRANCH_ID, name: 'Synthetic Town Office' };

export const BOARD = {
  today: '2026-12-07',
  flags: [
    { code: 'students_without_signed_agreement', count: 3, partial: false, records: [] },
    {
      code: 'invoices_outstanding_over_30_days',
      count: 2,
      partial: false,
      records: [
        { type: 'invoice', id: '00000000000000000000a601', label: 'INV-000001' },
        { type: 'invoice', id: '00000000000000000000a602', label: 'INV-000002' },
      ],
    },
    {
      code: 'counsellors_without_qualification',
      count: 1,
      partial: false,
      records: [{ type: 'member', id: COUNSELLOR_ID, label: 'Synthetic Counsellor' }],
    },
    { code: 'open_grievances', count: 0, partial: false, records: [] },
    { code: 'licence_missing', count: 0, partial: false, records: [] },
    {
      code: 'licence_expiring',
      count: 1,
      partial: false,
      records: [{ type: 'branch', id: BRANCH_ID, label: 'Synthetic Town Office' }],
    },
    { code: 'licence_expired', count: 0, partial: false, records: [] },
    {
      code: 'deposit_missing',
      count: 1,
      partial: false,
      records: [{ type: 'branch', id: BRANCH_ID, label: 'Synthetic Town Office' }],
    },
    { code: 'deposit_expiring', count: 0, partial: false, records: [] },
    { code: 'deposit_expired', count: 0, partial: false, records: [] },
  ],
  branches: [
    {
      branch: BRANCH_REF,
      licenceStatus: 'expiring',
      licenceExpiresOn: '2027-01-31',
      depositStatus: 'missing',
      depositExpiresOn: null,
    },
  ],
};

export const LICENCE = {
  id: LICENCE_ID,
  branchId: BRANCH_ID,
  number: 'SYNTHETIC-LICENCE-000',
  issuingBody: 'Synthetic Issuing Body',
  issuedOn: '2025-02-01',
  expiresOn: '2027-01-31',
  replacedAt: null,
  recordedBy: OWNER_REF,
  createdAt: '2026-12-01T10:00:00.000Z',
};

export const DEPOSIT = {
  id: DEPOSIT_ID,
  branchId: BRANCH_ID,
  form: 'cash_deposit',
  bank: 'Synthetic Bank',
  reference: 'SYNTHETIC-DEP-000',
  amountMinor: 123_400,
  currency: 'NPR',
  depositedOn: '2026-01-10',
  expiresOn: null,
  replacedAt: null,
  recordedBy: OWNER_REF,
  createdAt: '2026-12-01T10:00:00.000Z',
};

export function officeOf(overrides: Record<string, unknown> = {}) {
  return {
    branch: BRANCH_REF,
    licence: LICENCE,
    licenceStatus: 'expiring',
    deposit: null,
    depositStatus: 'missing',
    ...overrides,
  };
}

export const DEPOSIT_REQUIREMENT = {
  figureCode: 'np.deposit.amount',
  labelEn: 'Consultancy security deposit',
  amountMinor: 99_900,
  currency: 'NPR',
  per: 'office',
  sourceIds: ['N1', 'N2'],
  retrievedOn: '2026-12-05',
  confidence: 'M',
  noteEn: 'Synthetic note about the figure.',
  packCode: 'np',
  packVersion: '0.2.0',
  packNextReview: '2099-01-01',
};

export function qualificationOf(overrides: Record<string, unknown> = {}) {
  return {
    id: QUALIFICATION_ID,
    memberId: OWNER_MEMBER_ID,
    kind: 'degree',
    name: 'Synthetic Degree of Arts',
    institution: 'Synthetic University',
    provider: null,
    year: 2015,
    completedOn: null,
    recordedBy: OWNER_REF,
    createdAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

export const STAFF = [
  {
    member: { id: COUNSELLOR_ID, name: 'Synthetic Counsellor' },
    role: 'counsellor',
    branchIds: [BRANCH_ID],
    qualifications: [],
    activeStudentCount: 4,
  },
  {
    member: OWNER_REF,
    role: 'owner',
    branchIds: [],
    qualifications: [qualificationOf()],
    activeStudentCount: 0,
  },
];

export const GRIEVANCE_ROW = {
  id: GRIEVANCE_ID,
  receivedOn: '2026-12-02',
  channel: 'phone',
  branch: BRANCH_REF,
  status: 'open',
  assignee: null,
  createdAt: '2026-12-02T10:00:00.000Z',
};

export function grievanceOf(overrides: Record<string, unknown> = {}) {
  return {
    ...GRIEVANCE_ROW,
    student: null,
    complainantName: 'Synthetic Parent',
    complainantContact: 'parent@synthetic.invalid',
    summary: 'Synthetic complaint about a late call back.',
    resolution: null,
    resolvedOn: null,
    resolvedBy: null,
    recordedBy: OWNER_REF,
    nextStatuses: ['in_progress', 'resolved', 'closed'],
    ...overrides,
  };
}

export const GRIEVANCE_STEP = {
  id: '00000000000000000000a714',
  kind: 'note',
  text: 'Synthetic first step.',
  fromStatus: null,
  toStatus: null,
  assignee: null,
  by: OWNER_REF,
  createdAt: '2026-12-03T10:00:00.000Z',
};

export const REPORT_ROW = {
  id: REPORT_ID,
  kind: 'quarterly',
  periodStart: '2026-07-17',
  periodEnd: '2026-10-17',
  studentsSentCount: 1,
  remittanceCount: 1,
  submittedOn: null,
  createdBy: OWNER_REF,
  createdAt: '2026-11-01T10:00:00.000Z',
};

export const REPORT_PREVIEW_CONTENT = {
  studentsSent: [
    {
      studentName: 'Synthetic Student',
      destinationCountry: 'AU',
      institution: 'Synthetic Institute',
      level: 'Bachelor',
      course: 'Synthetic Studies',
      grantedOn: '2026-08-01',
    },
  ],
  remittances: [
    {
      paidOn: '2026-08-15',
      amountMinor: 500_000,
      currency: 'AUD',
      bank: 'Synthetic Bank',
      institution: 'Synthetic Institute',
    },
  ],
  remittanceTotals: [{ currency: 'AUD', amountMinor: 500_000 }],
  income: [],
};

export const AUDIT_EVENT = {
  id: '00000000000000000000a720',
  action: 'student.create',
  resourceType: 'student',
  resourceId: STUDENT_ID,
  actorKind: 'member',
  actorUserId: 'u-owner',
  onBehalfOfUserId: null,
  occurredAt: '2026-12-06T10:00:00.000Z',
  actor: OWNER_REF,
  onBehalfOf: null,
};

export const CSV_FILE = {
  fileName: 'audit-log-start-now.csv',
  csv: 'occurred_at,action\n2026-12-06,student.create\n',
  rowCount: 1,
  truncated: false,
};

/** What most compliance screens ask for besides their own data. */
export const COMPLIANCE_LOOKUPS = {
  ...LOOKUPS,
  'GET /compliance/board': ok(BOARD),
  'GET /compliance/reports?limit=1': page([REPORT_ROW]),
};
