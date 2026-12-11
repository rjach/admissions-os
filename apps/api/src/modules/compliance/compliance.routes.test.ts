import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MAX_DOWNLOAD_LINK_SECONDS } from '../../platform/storage/storage';
import { loadPackLibrary } from '../../platform/packs/load-packs';
import { createFakeStorage } from '../../test/fake-storage';
import { auditActionsOf } from '../../test/fake-tenant';
import {
  actorAs,
  BRANCH,
  call,
  describeRouteContracts,
  fakeWithMember,
  ME,
  ORG,
  RECORD,
  type Fake,
} from '../../test/route-contract';
import { SYNTHETIC } from '../../test/synthetic';
import { complianceRoutes } from './compliance.routes';

const NOW = new Date('2026-12-07T10:00:00.000Z');
const TODAY = '2026-12-07';
const TOMORROW = '2026-12-08';
const PACKS_DIRECTORY = fileURLToPath(new URL('../../../../../packs', import.meta.url));
const packs = await loadPackLibrary(PACKS_DIRECTORY);
const store = createFakeStorage();
const routes = complianceRoutes({ storage: store.storage, packs, clock: () => NOW });

const OTHER_BRANCH = '121212121212121212121212';
const LICENCE = '131313131313131313131313';
const DOCUMENT = '141414141414141414141414';
const REPORT = '151515151515151515151515';
const COLLEAGUE = '161616161616161616161616';

const validLicence = {
  number: 'SYNTH-LICENCE-000',
  issuingBody: 'Synthetic issuing body',
  issuedOn: '2026-01-01',
  expiresOn: '2027-01-01',
};
const validDeposit = {
  form: 'cash_deposit',
  bank: 'Synthetic Bank',
  reference: 'SYNTH-DEP-000',
  amountMinor: 100_00,
  depositedOn: '2026-01-01',
};
const validGrievance = {
  receivedOn: TODAY,
  channel: 'in_person',
  branchId: BRANCH,
  complainant: { name: 'Synthetic Complainant', contact: SYNTHETIC.phone },
  summary: 'Synthetic summary',
};
const validQualification = {
  kind: 'degree',
  name: 'Synthetic degree',
  institution: 'Synthetic university',
  year: 2020,
};
const period = 'kind=quarterly&periodStart=2026-07-17&periodEnd=2026-10-17';

describeRouteContracts(routes, [
  {
    name: 'GET /compliance/board',
    method: 'GET',
    url: '/compliance/board',
    action: 'compliance.read',
  },
  {
    name: 'GET /compliance/branches',
    method: 'GET',
    url: '/compliance/branches',
    action: 'compliance.read',
    invalid: { url: '/compliance/branches?limit=SYNTH-LIMIT', echo: 'SYNTH-LIMIT' },
  },
  {
    name: 'GET /compliance/deposit-requirement',
    method: 'GET',
    url: '/compliance/deposit-requirement',
    action: 'compliance.read',
  },
  {
    name: 'GET /compliance/branches/:branchId/licences',
    method: 'GET',
    url: `/compliance/branches/${BRANCH}/licences`,
    action: 'compliance.read',
    invalid: { url: '/compliance/branches/SYNTH-BRANCH/licences', echo: 'SYNTH-BRANCH' },
    readsRecord: true,
  },
  {
    name: 'POST /compliance/branches/:branchId/licences',
    method: 'POST',
    url: `/compliance/branches/${BRANCH}/licences`,
    action: 'licence.manage',
    body: validLicence,
    invalid: { body: { ...validLicence, orgId: 'SYNTH-ORG-000' }, echo: 'SYNTH-ORG-000' },
    readsRecord: true,
  },
  {
    name: 'PATCH /compliance/licences/:licenceId',
    method: 'PATCH',
    url: `/compliance/licences/${RECORD}`,
    action: 'licence.manage',
    body: { number: 'SYNTH-LICENCE-001' },
    invalid: { body: { expiresOn: 'SYNTH-DATE' }, echo: 'SYNTH-DATE' },
    readsRecord: true,
  },
  {
    name: 'GET /compliance/branches/:branchId/deposits',
    method: 'GET',
    url: `/compliance/branches/${BRANCH}/deposits`,
    action: 'compliance.read',
    readsRecord: true,
  },
  {
    name: 'POST /compliance/branches/:branchId/deposits',
    method: 'POST',
    url: `/compliance/branches/${BRANCH}/deposits`,
    action: 'licence.manage',
    body: validDeposit,
    invalid: { body: { ...validDeposit, amountMinor: 'SYNTH-AMT' }, echo: 'SYNTH-AMT' },
    readsRecord: true,
  },
  {
    name: 'PATCH /compliance/deposits/:depositId',
    method: 'PATCH',
    url: `/compliance/deposits/${RECORD}`,
    action: 'licence.manage',
    body: { bank: 'Synthetic Bank Two' },
    invalid: { body: { form: 'SYNTH-FORM' }, echo: 'SYNTH-FORM' },
    readsRecord: true,
  },
  {
    name: 'GET /compliance/staff',
    method: 'GET',
    url: '/compliance/staff',
    action: 'staff_register.read',
  },
  {
    name: 'POST /compliance/staff/:memberId/qualifications',
    method: 'POST',
    url: `/compliance/staff/${RECORD}/qualifications`,
    action: 'staff_register.manage',
    body: validQualification,
    invalid: { body: { ...validQualification, year: 'SYNTH-YEAR' }, echo: 'SYNTH-YEAR' },
    readsRecord: true,
  },
  {
    name: 'PUT /compliance/qualifications/:qualificationId',
    method: 'PUT',
    url: `/compliance/qualifications/${RECORD}`,
    action: 'staff_register.manage',
    body: validQualification,
    invalid: { body: { ...validQualification, kind: 'SYNTH-KIND' }, echo: 'SYNTH-KIND' },
    readsRecord: true,
  },
  {
    name: 'DELETE /compliance/qualifications/:qualificationId',
    method: 'DELETE',
    url: `/compliance/qualifications/${RECORD}`,
    action: 'staff_register.manage',
    invalid: { url: '/compliance/qualifications/SYNTH-QUAL', echo: 'SYNTH-QUAL' },
    readsRecord: true,
  },
  {
    name: 'POST /grievances',
    method: 'POST',
    url: '/grievances',
    action: 'grievance.create',
    body: { ...validGrievance, branchId: OTHER_BRANCH },
    invalid: { body: { ...validGrievance, channel: 'SYNTH-CHANNEL' }, echo: 'SYNTH-CHANNEL' },
  },
  {
    name: 'GET /grievances',
    method: 'GET',
    url: '/grievances',
    action: 'grievance.work_assigned',
    invalid: { url: '/grievances?status=SYNTH-STATUS', echo: 'SYNTH-STATUS' },
  },
  {
    name: 'GET /grievances/:grievanceId',
    method: 'GET',
    url: `/grievances/${RECORD}`,
    action: 'grievance.work_assigned',
    invalid: { url: '/grievances/SYNTH-GRIEVANCE', echo: 'SYNTH-GRIEVANCE' },
    readsRecord: true,
  },
  {
    name: 'GET /grievances/:grievanceId/steps',
    method: 'GET',
    url: `/grievances/${RECORD}/steps`,
    action: 'grievance.work_assigned',
    readsRecord: true,
  },
  {
    name: 'POST /grievances/:grievanceId/steps',
    method: 'POST',
    url: `/grievances/${RECORD}/steps`,
    action: 'grievance.work_assigned',
    body: { text: 'Synthetic note' },
    invalid: { body: { text: 'Synthetic note', orgId: 'SYNTH-ORG-000' }, echo: 'SYNTH-ORG-000' },
    readsRecord: true,
  },
  {
    name: 'POST /grievances/:grievanceId/assign',
    method: 'POST',
    url: `/grievances/${RECORD}/assign`,
    action: 'grievance.manage',
    body: { memberId: COLLEAGUE },
    invalid: { body: { memberId: 'SYNTH-MEMBER' }, echo: 'SYNTH-MEMBER' },
    readsRecord: true,
  },
  {
    name: 'POST /grievances/:grievanceId/status',
    method: 'POST',
    url: `/grievances/${RECORD}/status`,
    action: 'grievance.manage',
    body: { status: 'in_progress' },
    invalid: { body: { status: 'SYNTH-STATUS' }, echo: 'SYNTH-STATUS' },
    readsRecord: true,
  },
  {
    name: 'POST /grievances/:grievanceId/resolve',
    method: 'POST',
    url: `/grievances/${RECORD}/resolve`,
    action: 'grievance.manage',
    body: { resolution: 'Synthetic resolution', resolvedOn: TODAY },
    invalid: { body: { resolution: 'x', resolvedOn: 'SYNTH-DATE' }, echo: 'SYNTH-DATE' },
    readsRecord: true,
  },
  {
    name: 'GET /compliance/documents',
    method: 'GET',
    url: `/compliance/documents?purpose=premises&subjectId=${BRANCH}`,
    action: 'compliance.read',
    invalid: {
      url: `/compliance/documents?purpose=SYNTH-PURPOSE&subjectId=${BRANCH}`,
      echo: 'SYNTH-PURPOSE',
    },
    readsRecord: true,
  },
  {
    name: 'POST /compliance/documents/upload-ticket',
    method: 'POST',
    url: '/compliance/documents/upload-ticket',
    action: 'compliance.read',
    body: { purpose: 'licence', subjectId: RECORD },
    invalid: { body: { purpose: 'licence', subjectId: 'SYNTH-SUBJECT' }, echo: 'SYNTH-SUBJECT' },
    readsRecord: true,
  },
  {
    name: 'POST /compliance/documents/:documentId/complete',
    method: 'POST',
    url: `/compliance/documents/${RECORD}/complete`,
    action: 'compliance.read',
    invalid: { url: '/compliance/documents/SYNTH-DOC/complete', echo: 'SYNTH-DOC' },
    readsRecord: true,
  },
  {
    name: 'GET /compliance/documents/:documentId/check',
    method: 'GET',
    url: `/compliance/documents/${RECORD}/check`,
    action: 'compliance.read',
    readsRecord: true,
  },
  {
    name: 'POST /compliance/documents/:documentId/download-link',
    method: 'POST',
    url: `/compliance/documents/${RECORD}/download-link`,
    action: 'compliance.read',
    readsRecord: true,
  },
  {
    name: 'GET /compliance/reports/preview',
    method: 'GET',
    url: `/compliance/reports/preview?${period}`,
    action: 'compliance_report.manage',
    invalid: {
      url: '/compliance/reports/preview?kind=quarterly&periodStart=SYNTH-DATE&periodEnd=2026-10-17',
      echo: 'SYNTH-DATE',
    },
  },
  {
    name: 'POST /compliance/reports',
    method: 'POST',
    url: '/compliance/reports',
    action: 'compliance_report.manage',
    body: { kind: 'quarterly', periodStart: '2026-07-17', periodEnd: '2026-10-17', income: [] },
    invalid: {
      body: {
        kind: 'quarterly',
        periodStart: '2026-07-17',
        periodEnd: '2028-10-17',
        income: [],
        orgId: 'SYNTH-ORG-000',
      },
      echo: 'SYNTH-ORG-000',
    },
  },
  {
    name: 'GET /compliance/reports',
    method: 'GET',
    url: '/compliance/reports',
    action: 'compliance_report.manage',
  },
  {
    name: 'GET /compliance/reports/:reportId',
    method: 'GET',
    url: `/compliance/reports/${RECORD}`,
    action: 'compliance_report.manage',
    readsRecord: true,
  },
  {
    name: 'POST /compliance/reports/:reportId/submitted',
    method: 'POST',
    url: `/compliance/reports/${RECORD}/submitted`,
    action: 'compliance_report.manage',
    body: { submittedOn: TODAY, submissionReference: 'SYNTH-SUB-000' },
    invalid: { body: { submittedOn: 'SYNTH-DATE', submissionReference: 'x' }, echo: 'SYNTH-DATE' },
    readsRecord: true,
  },
  {
    name: 'POST /compliance/reports/:reportId/export',
    method: 'POST',
    url: `/compliance/reports/${RECORD}/export`,
    action: 'compliance_report.manage',
    readsRecord: true,
  },
  {
    name: 'POST /compliance/fee-ledger/export',
    method: 'POST',
    url: '/compliance/fee-ledger/export',
    action: 'compliance_report.manage',
    body: { periodStart: '2026-07-17', periodEnd: '2026-10-17' },
    invalid: { body: { periodStart: 'SYNTH-DATE', periodEnd: '2026-10-17' }, echo: 'SYNTH-DATE' },
  },
]);

function withBranch(fake: Fake, branchId = BRANCH) {
  fake.tenant.branch?.findFirst?.mockImplementation((args: { where: { id: string } }) =>
    Promise.resolve(args.where.id === branchId ? { id: branchId, name: 'Synthetic Office' } : null),
  );
}

describe('licences and deposits', () => {
  it('records a licence, writes licence.record and answers with its ID only', async () => {
    const fake = fakeWithMember();
    withBranch(fake);
    fake.tenant.branchLicence?.create?.mockResolvedValue({ id: LICENCE, orgId: ORG });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/compliance/branches/${BRANCH}/licences`,
      body: validLicence,
    });
    expect(response.json()).toEqual({ licenceId: LICENCE });
    expect(auditActionsOf(fake.tenant)).toEqual(['licence.record']);
    expect(fake.tenant.branchLicence?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ orgId: ORG, currentSlot: BRANCH }) as unknown,
      }),
    );
  });

  it('refuses an issue date in the future, naming the field and not the value', async () => {
    const fake = fakeWithMember();
    withBranch(fake);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/compliance/branches/${BRANCH}/licences`,
      body: { ...validLicence, issuedOn: TOMORROW, expiresOn: '2027-12-08' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain(TOMORROW);
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('gives a branch manager not_found for the history of an office that is not theirs', async () => {
    const fake = fakeWithMember();
    withBranch(fake, OTHER_BRANCH);
    const response = await call(routes, fake, actorAs('branch_manager'), {
      method: 'GET',
      url: `/compliance/branches/${OTHER_BRANCH}/licences`,
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(fake.tenant.branchLicence?.findMany).not.toHaveBeenCalled();
  });

  it('shows the pack deposit figure with its source and the pack review date', async () => {
    const response = await call(routes, fakeWithMember(), actorAs('owner'), {
      method: 'GET',
      url: '/compliance/deposit-requirement',
    });
    const body = response.json<Record<string, unknown>>();
    expect(body).toMatchObject({ figureCode: 'np.deposit.amount', packCode: 'np' });
    expect(body.packNextReview).toEqual(expect.any(String));
  });
});

describe('grievances', () => {
  it('records a grievance at an office of the recorder and writes grievance.create', async () => {
    const fake = fakeWithMember();
    withBranch(fake);
    fake.tenant.grievance?.create?.mockResolvedValue({ id: RECORD });
    const response = await call(routes, fake, actorAs('front_desk'), {
      method: 'POST',
      url: '/grievances',
      body: validGrievance,
    });
    expect(response.json()).toEqual({ grievanceId: RECORD });
    expect(auditActionsOf(fake.tenant)).toEqual(['grievance.create']);
  });

  it('refuses a grievance at an office outside the recorder’s branches as not_found', async () => {
    const fake = fakeWithMember();
    withBranch(fake, OTHER_BRANCH);
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: '/grievances',
      body: { ...validGrievance, branchId: OTHER_BRANCH },
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(fake.tenant.grievance?.create).not.toHaveBeenCalled();
  });

  it('lists only the grievances assigned to a person who does not manage them', async () => {
    const fake = fakeWithMember();
    await call(routes, fake, actorAs('counsellor'), { method: 'GET', url: '/grievances' });
    expect(fake.tenant.grievance?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ assignedMemberId: ME }, {}, {}] },
      }),
    );
  });

  it('returns only the fields of the grievance schema', async () => {
    const fake = fakeWithMember();
    fake.tenant.grievance?.findFirst?.mockResolvedValue({
      id: RECORD,
      orgId: ORG,
      receivedOn: TODAY,
      channel: 'phone',
      branchId: BRANCH,
      status: 'open',
      assignedMemberId: null,
      createdAt: NOW,
      studentId: null,
      complainantName: 'Synthetic Complainant',
      complainantContact: SYNTHETIC.phone,
      summary: 'Synthetic summary',
      resolution: null,
      resolvedOn: null,
      resolvedByMemberId: null,
      recordedByMemberId: ME,
    });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: `/grievances/${RECORD}`,
    });
    const body = response.json<Record<string, unknown>>();
    expect(Object.keys(body).sort()).toEqual(
      [
        'id',
        'receivedOn',
        'channel',
        'branch',
        'status',
        'assignee',
        'createdAt',
        'student',
        'complainantName',
        'complainantContact',
        'summary',
        'resolution',
        'resolvedOn',
        'resolvedBy',
        'recordedBy',
        'nextStatuses',
      ].sort(),
    );
    expect(body.nextStatuses).toEqual(['in_progress', 'resolved', 'closed']);
  });

  it('refuses a move the status machine does not allow', async () => {
    const fake = fakeWithMember();
    fake.tenant.grievance?.findFirst?.mockResolvedValue({
      id: RECORD,
      status: 'closed',
      receivedOn: TODAY,
    });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/grievances/${RECORD}/status`,
      body: { status: 'in_progress' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('resolves an open grievance and writes grievance.resolve', async () => {
    const fake = fakeWithMember();
    fake.tenant.grievance?.findFirst?.mockResolvedValue({
      id: RECORD,
      status: 'open',
      receivedOn: TODAY,
    });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/grievances/${RECORD}/resolve`,
      body: { resolution: 'Synthetic resolution', resolvedOn: TODAY },
    });
    expect(response.json()).toEqual({ grievanceId: RECORD });
    expect(auditActionsOf(fake.tenant)).toEqual(['grievance.resolve']);
  });
});

describe('staff register', () => {
  it('adds a qualification for a colleague of the manager’s office and writes the audit event', async () => {
    const fake = fakeWithMember();
    fake.tenant.membership?.findUnique?.mockResolvedValue({
      id: COLLEAGUE,
      status: 'active',
      branchIds: [BRANCH],
    });
    fake.tenant.staffQualification?.create?.mockResolvedValue({ id: RECORD });
    const response = await call(routes, fake, actorAs('branch_manager'), {
      method: 'POST',
      url: `/compliance/staff/${COLLEAGUE}/qualifications`,
      body: validQualification,
    });
    expect(response.json()).toEqual({ qualificationId: RECORD });
    expect(auditActionsOf(fake.tenant)).toEqual(['staff_qualification.add']);
  });

  it('gives a branch manager not_found for a colleague of another office', async () => {
    const fake = fakeWithMember();
    fake.tenant.membership?.findUnique?.mockResolvedValue({
      id: COLLEAGUE,
      status: 'active',
      branchIds: [OTHER_BRANCH],
    });
    const response = await call(routes, fake, actorAs('branch_manager'), {
      method: 'POST',
      url: `/compliance/staff/${COLLEAGUE}/qualifications`,
      body: validQualification,
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('compliance documents', () => {
  it('refuses a branch manager a licence upload: it needs licence.manage', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, actorAs('branch_manager'), {
      method: 'POST',
      url: '/compliance/documents/upload-ticket',
      body: { purpose: 'licence', subjectId: LICENCE },
    });
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('issues a ticket into quarantine for a file with no student', async () => {
    const fake = fakeWithMember();
    fake.tenant.branchLicence?.findFirst?.mockResolvedValue({ id: LICENCE, branchId: BRANCH });
    fake.tenant.document?.create?.mockResolvedValue({ id: DOCUMENT });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: '/compliance/documents/upload-ticket',
      body: { purpose: 'licence', subjectId: LICENCE },
    });
    expect(response.json()).toMatchObject({ documentId: DOCUMENT });
    expect(auditActionsOf(fake.tenant)).toEqual(['compliance_document.upload_start']);
    const data = (
      fake.tenant.document?.create?.mock.calls[0]?.[0] as { data: Record<string, unknown> }
    ).data;
    expect(data).toMatchObject({
      orgId: ORG,
      purpose: 'licence',
      branchLicenceId: LICENCE,
      complianceBranchId: BRANCH,
    });
    expect(data.studentId).toBeUndefined();
    expect(data.storageKey).toMatch(new RegExp(`^org/${ORG}/quarantine/`));
  });

  it('looks a document up among compliance purposes only, so a student file is not found', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/compliance/documents/${DOCUMENT}/download-link`,
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(fake.tenant.document?.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: DOCUMENT,
          purpose: { in: ['licence', 'deposit', 'premises', 'staff_qualification'] },
        },
      }),
    );
  });

  it('creates a short-lived link to a released premises file and audits it', async () => {
    const fake = fakeWithMember();
    withBranch(fake);
    fake.tenant.document?.findFirst?.mockResolvedValue({
      id: DOCUMENT,
      purpose: 'premises',
      status: 'current',
      storageKey: `org/${ORG}/documents/0f0f0f0f-0000-4000-8000-000000000001`,
      storedKind: 'image',
      complianceBranchId: BRANCH,
      branchLicenceId: null,
      branchDepositId: null,
      staffQualificationId: null,
    });
    const response = await call(routes, fake, actorAs('branch_manager'), {
      method: 'POST',
      url: `/compliance/documents/${DOCUMENT}/download-link`,
    });
    const body = response.json<{ expiresInSeconds: number }>();
    expect(body.expiresInSeconds).toBeLessThanOrEqual(MAX_DOWNLOAD_LINK_SECONDS);
    expect(auditActionsOf(fake.tenant)).toEqual(['compliance_document.download']);
  });

  it('gives a branch manager not_found for a premises file of another office', async () => {
    const fake = fakeWithMember();
    withBranch(fake, OTHER_BRANCH);
    fake.tenant.document?.findFirst?.mockResolvedValue({
      id: DOCUMENT,
      purpose: 'premises',
      status: 'current',
      storageKey: `org/${ORG}/documents/0f0f0f0f-0000-4000-8000-000000000001`,
      storedKind: 'image',
      complianceBranchId: OTHER_BRANCH,
      branchLicenceId: null,
      branchDepositId: null,
      staffQualificationId: null,
    });
    const response = await call(routes, fake, actorAs('branch_manager'), {
      method: 'POST',
      url: `/compliance/documents/${DOCUMENT}/download-link`,
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });
});

describe('reports and exports', () => {
  const snapshot = {
    studentsSent: [
      {
        studentName: '=SYNTH-FORMULA()',
        destinationCountry: 'AU',
        institution: '+Synthetic University',
        level: null,
        course: '-Synthetic course',
        grantedOn: '2026-08-01',
      },
    ],
    remittances: [],
    remittanceTotals: [],
    income: [],
  };

  it('exports a saved report with formula-looking cells made inert, and audits it', async () => {
    const fake = fakeWithMember();
    fake.tenant.complianceReport?.findUnique?.mockResolvedValue({
      id: REPORT,
      kind: 'quarterly',
      periodStart: '2026-07-17',
      periodEnd: '2026-10-17',
      studentsSentCount: 1,
      remittanceCount: 0,
      submittedOn: null,
      createdByMemberId: ME,
      createdAt: NOW,
      snapshot,
      submissionReference: null,
      submittedByMemberId: null,
    });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/compliance/reports/${REPORT}/export`,
    });
    const body = response.json<{ csv: string; fileName: string }>();
    expect(body.csv).toContain("'=SYNTH-FORMULA()");
    expect(body.csv).toContain("'+Synthetic University");
    expect(body.csv).toContain("'-Synthetic course");
    expect(body.fileName).toBe('quarterly-report-2026-07-17-2026-10-17.csv');
    expect(auditActionsOf(fake.tenant)).toEqual(['compliance_report.export']);
  });

  it('refuses to mark a report submitted twice', async () => {
    const fake = fakeWithMember();
    fake.tenant.complianceReport?.findUnique?.mockResolvedValue({ id: REPORT });
    fake.tenant.complianceReport?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/compliance/reports/${REPORT}/submitted`,
      body: { submittedOn: TODAY, submissionReference: 'SYNTH-SUB-000' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('exports the fee ledger, audited against the organisation, without the organisation in the body', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: '/compliance/fee-ledger/export',
      body: { periodStart: '2026-07-17', periodEnd: '2026-10-17' },
    });
    const body = response.json<Record<string, unknown>>();
    expect(Object.keys(body).sort()).toEqual(['csv', 'fileName', 'rowCount', 'truncated']);
    expect(body).toMatchObject({ rowCount: 0, truncated: false });
    const audit = fake.tenant.auditEvent?.create?.mock.calls[0]?.[0] as {
      data: { action: string; resourceType: string; resourceId: string };
    };
    expect(audit.data).toMatchObject({
      action: 'fee_ledger.export',
      resourceType: 'organisation',
      resourceId: ORG,
    });
  });

  it('marks the fee ledger truncated beyond the export cap', async () => {
    const fake = fakeWithMember();
    const receipts = Array.from({ length: 10_001 }, (_, index) => ({
      number: `R-${String(index)}`,
      paidOn: '2026-08-01',
      studentId: RECORD,
      amountMinor: 100,
      currency: 'NPR',
      state: 'valid',
      channel: 'cash',
      bankReference: null,
      invoiceNumber: null,
    }));
    fake.tenant.receipt?.findMany?.mockResolvedValue(receipts);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: '/compliance/fee-ledger/export',
      body: { periodStart: '2026-07-17', periodEnd: '2026-10-17' },
    });
    expect(response.json()).toMatchObject({ rowCount: 10_000, truncated: true });
  });
});

describe('complaint handling while the organisation is suspended', () => {
  // The founder kept it blocked on 10 December 2026 (.rstack/plans/release-1.md, area 11).
  it.each([
    ['/grievances', validGrievance],
    [`/grievances/${RECORD}/steps`, { note: 'Synthetic note' }],
    [`/grievances/${RECORD}/resolve`, { outcome: 'Synthetic outcome' }],
  ] as const)('refuses POST %s', async (url, body) => {
    const fake = fakeWithMember();
    const response = await call(
      routes,
      fake,
      { ...actorAs('owner'), kind: 'member', organisationStatus: 'suspended' },
      { method: 'POST', url, body },
    );
    expect(response.json()).toMatchObject({ error: { code: 'organisation_suspended' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });
});
