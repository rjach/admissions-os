import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { deriveFieldKey, sealField } from '../../platform/field-encryption';
import { auditActionsOf } from '../../test/fake-tenant';
import {
  actorAs,
  BRANCH,
  call,
  describeRouteContracts,
  fakeWithMember,
  ME,
  ORG,
  OTHER_MEMBER,
  RECORD,
  type Fake,
  supportInOrg,
} from '../../test/route-contract';
import { SYNTHETIC } from '../../test/synthetic';
import { studentRoutes } from './students.routes';

const fieldKey = deriveFieldKey(randomBytes(32));
const routes = studentRoutes({ fieldKey });
const NOW = new Date('2026-12-06T10:00:00.000Z');

const createBody = {
  fullName: SYNTHETIC.studentName,
  phone: '+977 9800000000',
  branchId: BRANCH,
  passportNumber: SYNTHETIC.passportNumber,
};

describeRouteContracts(routes, [
  {
    name: 'GET /students',
    method: 'GET',
    url: '/students',
    action: 'student.read',
    invalid: { url: '/students?stage=SYNTHETIC-STAGE', echo: 'SYNTHETIC-STAGE' },
  },
  {
    name: 'POST /students/search',
    method: 'POST',
    url: '/students/search',
    action: 'student.search',
    body: { text: SYNTHETIC.studentName },
    invalid: { body: { text: SYNTHETIC.studentName, orgId: ORG }, echo: ORG },
  },
  {
    name: 'GET /students/:studentId',
    method: 'GET',
    url: `/students/${RECORD}`,
    action: 'student.read',
    invalid: { url: '/students/SYNTHETIC-ID', echo: 'SYNTHETIC-ID' },
    readsRecord: true,
  },
  {
    name: 'POST /students',
    method: 'POST',
    url: '/students',
    action: 'student.create',
    body: createBody,
    invalid: {
      body: { ...createBody, passportNumber: `${SYNTHETIC.passportNumber}!` },
      echo: SYNTHETIC.passportNumber,
    },
  },
  {
    name: 'PATCH /students/:studentId',
    method: 'PATCH',
    url: `/students/${RECORD}`,
    action: 'student.update',
    body: { fullName: SYNTHETIC.studentName },
    invalid: { body: { phone: 'SYNTHETIC-PHONE-x' }, echo: 'SYNTHETIC-PHONE-x' },
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/assign',
    method: 'POST',
    url: `/students/${RECORD}/assign`,
    action: 'student.assign',
    body: { counsellorMemberId: OTHER_MEMBER },
    invalid: { body: { counsellorMemberId: 'SYNTHETIC-MEMBER' }, echo: 'SYNTHETIC-MEMBER' },
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/stage',
    method: 'POST',
    url: `/students/${RECORD}/stage`,
    action: 'student.stage_change',
    body: { stage: 'documents' },
    invalid: { body: { stage: 'SYNTHETIC-STAGE' }, echo: 'SYNTHETIC-STAGE' },
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/reveal/passport-number',
    method: 'POST',
    url: `/students/${RECORD}/reveal/passport-number`,
    action: 'student.reveal_sensitive',
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/reveal/date-of-birth',
    method: 'POST',
    url: `/students/${RECORD}/reveal/date-of-birth`,
    action: 'student.reveal_sensitive',
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/notes',
    method: 'POST',
    url: `/students/${RECORD}/notes`,
    action: 'note.create',
    body: { kind: 'advice', text: 'Synthetic advice note' },
    invalid: { body: { kind: 'contact', text: 'SYNTHETIC-NOTE' }, echo: 'SYNTHETIC-NOTE' },
    readsRecord: true,
  },
  {
    name: 'GET /students/:studentId/timeline',
    method: 'GET',
    url: `/students/${RECORD}/timeline`,
    action: 'student.read',
    invalid: { url: `/students/${RECORD}/timeline?cursor=SYNTHETIC-C`, echo: 'SYNTHETIC-C' },
    readsRecord: true,
  },
]);

const storedStudent = {
  id: RECORD,
  fullName: SYNTHETIC.studentName,
  stage: 'onboarding',
  branchId: BRANCH,
  counsellorMemberId: ME,
  intake: '2027-02',
  destinationCountry: 'AU',
  updatedAt: NOW,
  phone: SYNTHETIC.phone,
  email: SYNTHETIC.email,
  preferredLanguage: 'ne',
  levelSought: 'bachelor',
  documentationOfficerMemberId: null,
  leadId: null,
  createdAt: NOW,
  passportNumberSealed: sealField(fieldKey, SYNTHETIC.passportNumber, {
    orgId: ORG,
    model: 'Student',
    field: 'passportNumber',
  }),
  dateOfBirthSealed: null,
};

function withStudent(fake: Fake) {
  fake.tenant.student?.findFirst?.mockResolvedValue({
    id: RECORD,
    branchId: BRANCH,
    stage: 'onboarding',
    leadId: null,
  });
  fake.tenant.student?.findUniqueOrThrow?.mockResolvedValue(storedStudent);
  fake.tenant.membership?.findMany?.mockResolvedValue([
    { id: ME, displayName: 'Synthetic Counsellor' },
  ]);
  return fake;
}

describe('GET /students', () => {
  it('limits a counsellor to the students they counsel', async () => {
    const fake = fakeWithMember();
    await call(routes, fake, actorAs('counsellor'), { method: 'GET', url: '/students' });
    const where = JSON.stringify(fake.tenant.student?.findMany?.mock.calls[0]?.[0]);
    expect(where).toContain(`"counsellorMemberId":"${ME}"`);
  });

  it('limits a branch manager to their branches', async () => {
    const fake = fakeWithMember();
    await call(routes, fake, actorAs('branch_manager'), { method: 'GET', url: '/students' });
    const where = JSON.stringify(fake.tenant.student?.findMany?.mock.calls[0]?.[0]);
    expect(where).toContain(`"branchId":{"in":["${BRANCH}"]}`);
  });

  it('returns only the list fields', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.student?.findMany?.mockResolvedValue([storedStudent]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/students',
    });
    const body = response.json<{ items: Record<string, unknown>[] }>();
    expect(Object.keys(body.items[0] ?? {}).sort()).toEqual([
      'branchId',
      'counsellor',
      'destinationCountry',
      'fullName',
      'id',
      'intake',
      'stage',
      'updatedAt',
    ]);
    expect(response.body).not.toContain(SYNTHETIC.phone);
  });
});

describe('POST /students/search', () => {
  it('audits the search and never stores the text in the event', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: '/students/search',
      body: { text: SYNTHETIC.studentName },
    });
    expect(response.statusCode).toBe(200);
    expect(auditActionsOf(fake.tenant)).toEqual(['student.search']);
    expect(JSON.stringify(fake.tenant.auditEvent?.create?.mock.calls)).not.toContain(
      SYNTHETIC.studentName,
    );
  });
});

describe('GET /students/:studentId', () => {
  it('masks sensitive fields', async () => {
    const response = await call(routes, withStudent(fakeWithMember()), actorAs('owner'), {
      method: 'GET',
      url: `/students/${RECORD}`,
    });
    expect(response.json()).toMatchObject({
      sensitive: { passportNumber: { isSet: true }, dateOfBirth: { isSet: false } },
      counsellor: { id: ME, name: 'Synthetic Counsellor' },
      nextStages: ['documents', 'withdrawn'],
    });
    expect(response.body).not.toContain(SYNTHETIC.passportNumber);
    expect(response.body).not.toContain('Sealed');
  });
});

describe('POST /students', () => {
  it('seals the passport number, makes a counsellor the counsellor, and audits', async () => {
    const fake = fakeWithMember();
    fake.tenant.branch?.findFirst?.mockResolvedValue({ id: BRANCH });
    fake.tenant.student?.create?.mockResolvedValue({ id: RECORD });
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: '/students',
      body: createBody,
    });
    expect(response.json()).toEqual({ studentId: RECORD });
    const data = (
      fake.tenant.student?.create?.mock.calls[0]?.[0] as { data: Record<string, unknown> }
    ).data;
    expect(data).toMatchObject({ orgId: ORG, counsellorMemberId: ME, phoneKey: '9800000000' });
    expect(JSON.stringify(data)).not.toContain(SYNTHETIC.passportNumber);
    expect(auditActionsOf(fake.tenant)).toEqual(['student.create']);
  });

  it('refuses a branch the person does not work in', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, actorAs('counsellor', []), {
      method: 'POST',
      url: '/students',
      body: createBody,
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('refuses a counsellor naming another counsellor', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: '/students',
      body: { ...createBody, counsellorMemberId: OTHER_MEMBER },
    });
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });
});

describe('POST /students/:studentId/reveal/passport-number', () => {
  it('returns the value in clear and audits the reveal of that field', async () => {
    const fake = withStudent(fakeWithMember());
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `/students/${RECORD}/reveal/passport-number`,
    });
    expect(response.json()).toEqual({
      studentId: RECORD,
      field: 'passportNumber',
      value: SYNTHETIC.passportNumber,
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['student.reveal_passport_number']);
  });

  it('returns null for a field that is not recorded', async () => {
    const fake = withStudent(fakeWithMember());
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/students/${RECORD}/reveal/date-of-birth`,
    });
    expect(response.json()).toMatchObject({ field: 'dateOfBirth', value: null });
    expect(auditActionsOf(fake.tenant)).toEqual(['student.reveal_date_of_birth']);
  });
});

describe('POST /students/:studentId/stage', () => {
  const move = (fake: Fake, role: Parameters<typeof actorAs>[0], stage: string) =>
    call(routes, fake, actorAs(role), {
      method: 'POST',
      url: `/students/${RECORD}/stage`,
      body: { stage },
    });

  const consentRecord = (withdrawnAt: Date | null) => ({
    id: OTHER_MEMBER,
    noticeVersion: '2026-12-08.draft-2',
    servicePurposeAccepted: true,
    crossBorderAccepted: true,
    aiReadingAccepted: false,
    givenBy: 'student',
    channel: 'portal',
    acceptedAt: NOW,
    withdrawnAt,
  });

  /** A student with current consent. */
  const withConsent = (fake: Fake): Fake => {
    fake.tenant.consentRecord?.findFirst?.mockResolvedValue(consentRecord(null));
    return fake;
  };

  /** A student with current consent and a signed agreement, so the onboarding gates are passed. */
  const withSignedAgreement = (fake: Fake): Fake => {
    fake.tenant.serviceAgreement?.count?.mockResolvedValue(1);
    return withConsent(fake);
  };

  it('moves along the table, records the change and audits', async () => {
    const fake = withSignedAgreement(withStudent(fakeWithMember()));
    const response = await move(fake, 'counsellor', 'documents');
    expect(response.json()).toEqual({ studentId: RECORD });
    expect(fake.tenant.studentStageChange?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ fromStage: 'onboarding', toStage: 'documents' }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['student.stage_change']);
  });

  it('refuses a move the table does not list', async () => {
    const fake = withStudent(fakeWithMember());
    const response = await move(fake, 'owner', 'abroad');
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
    expect(fake.tenant.student?.updateMany).not.toHaveBeenCalled();
  });

  it('refuses a move the role may not make', async () => {
    const fake = withStudent(fakeWithMember());
    const response = await move(fake, 'documentation_officer', 'documents');
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });

  it('reports a conflict when the stage changed meanwhile', async () => {
    const fake = withSignedAgreement(withStudent(fakeWithMember()));
    fake.tenant.student?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await move(fake, 'counsellor', 'documents');
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(fake.tenant.student?.updateMany).toHaveBeenCalled();
  });

  it('keeps a student in onboarding until consent is given and an agreement is signed', async () => {
    const fake = withStudent(fakeWithMember());
    const response = await move(fake, 'counsellor', 'documents');
    expect(response.json()).toMatchObject({
      error: {
        code: 'conflict',
        issues: [
          { path: 'gate', message: 'current_consent' },
          { path: 'gate', message: 'signed_agreement' },
        ],
      },
    });
    expect(fake.tenant.student?.updateMany).not.toHaveBeenCalled();
  });

  it('keeps a student in onboarding when their consent was withdrawn', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.serviceAgreement?.count?.mockResolvedValue(1);
    fake.tenant.consentRecord?.findFirst?.mockResolvedValue(consentRecord(NOW));
    const response = await move(fake, 'counsellor', 'documents');
    expect(response.json()).toMatchObject({
      error: { code: 'conflict', issues: [{ path: 'gate', message: 'current_consent' }] },
    });
    expect(fake.tenant.student?.updateMany).not.toHaveBeenCalled();
  });

  it('keeps a student in onboarding until an agreement is signed', async () => {
    const fake = withConsent(withStudent(fakeWithMember()));
    const response = await move(fake, 'counsellor', 'documents');
    expect(response.json()).toMatchObject({
      error: { code: 'conflict', issues: [{ path: 'gate', message: 'signed_agreement' }] },
    });
    expect(fake.tenant.student?.updateMany).not.toHaveBeenCalled();
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('keeps a file out of applications until it is approved', async () => {
    const fake = withSignedAgreement(withStudent(fakeWithMember()));
    fake.tenant.student?.findFirst?.mockResolvedValue({
      id: RECORD,
      branchId: BRANCH,
      stage: 'documents',
      leadId: null,
    });
    const response = await move(fake, 'documentation_officer', 'applications');
    expect(response.json()).toMatchObject({
      error: { code: 'conflict', issues: [{ path: 'gate', message: 'file_approval' }] },
    });
    expect(fake.tenant.student?.updateMany).not.toHaveBeenCalled();
  });

  it('lets an approved file with a signed agreement move to applications', async () => {
    const fake = withSignedAgreement(withStudent(fakeWithMember()));
    fake.tenant.fileApproval?.count?.mockResolvedValue(1);
    fake.tenant.student?.findFirst?.mockResolvedValue({
      id: RECORD,
      branchId: BRANCH,
      stage: 'documents',
      leadId: null,
    });
    const response = await move(fake, 'documentation_officer', 'applications');
    expect(response.json()).toEqual({ studentId: RECORD });
  });

  const inEnrolment = (fake: Fake): Fake => {
    fake.tenant.student?.findFirst?.mockResolvedValue({
      id: RECORD,
      branchId: BRANCH,
      stage: 'enrolment',
      leadId: null,
    });
    return fake;
  };

  it('keeps a student out of the visa stage until an application has its CoE issued', async () => {
    const fake = inEnrolment(fakeWithMember());
    const response = await move(fake, 'documentation_officer', 'visa');
    expect(response.json()).toMatchObject({
      error: { code: 'conflict', issues: [{ path: 'gate', message: 'coe_issued' }] },
    });
    expect(fake.tenant.application?.count).toHaveBeenCalledWith({
      where: { studentId: RECORD, stage: 'coe_issued' },
    });
    expect(fake.tenant.student?.updateMany).not.toHaveBeenCalled();
  });

  it('lets a student with a CoE issued move to the visa stage', async () => {
    const fake = inEnrolment(fakeWithMember());
    fake.tenant.application?.count?.mockResolvedValue(1);
    const response = await move(fake, 'documentation_officer', 'visa');
    expect(response.json()).toEqual({ studentId: RECORD });
  });

  it('never gates a move back', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.student?.findFirst?.mockResolvedValue({
      id: RECORD,
      branchId: BRANCH,
      stage: 'documents',
      leadId: null,
    });
    const response = await move(fake, 'counsellor', 'onboarding');
    expect(response.json()).toEqual({ studentId: RECORD });
  });
});

describe('POST /students/:studentId/assign', () => {
  it('refuses a documentation officer as counsellor', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.membership?.findUnique?.mockResolvedValue({
      id: OTHER_MEMBER,
      role: 'documentation_officer',
      status: 'active',
      branchIds: [],
    });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/students/${RECORD}/assign`,
      body: { counsellorMemberId: OTHER_MEMBER },
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
  });

  it('assigns an active counsellor and audits', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.membership?.findUnique?.mockResolvedValue({
      id: OTHER_MEMBER,
      role: 'counsellor',
      status: 'active',
      branchIds: [],
    });
    const response = await call(routes, fake, actorAs('branch_manager'), {
      method: 'POST',
      url: `/students/${RECORD}/assign`,
      body: { counsellorMemberId: OTHER_MEMBER, documentationOfficerMemberId: null },
    });
    expect(response.json()).toEqual({ studentId: RECORD });
    expect(auditActionsOf(fake.tenant)).toEqual(['student.assign']);
  });
  it('moves the student’s applications on the board with them', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.membership?.findUnique?.mockResolvedValue({
      id: OTHER_MEMBER,
      role: 'counsellor',
      status: 'active',
      branchIds: [],
    });
    await call(routes, fake, actorAs('branch_manager'), {
      method: 'POST',
      url: `/students/${RECORD}/assign`,
      body: { counsellorMemberId: OTHER_MEMBER },
    });
    expect(fake.tenant.application?.updateMany).toHaveBeenCalledWith({
      where: { studentId: RECORD },
      data: {
        branchId: undefined,
        counsellorMemberId: OTHER_MEMBER,
        documentationOfficerMemberId: undefined,
      },
    });
  });

  it('moves the student’s visa cases on the board with them', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.membership?.findUnique?.mockResolvedValue({
      id: OTHER_MEMBER,
      role: 'counsellor',
      status: 'active',
      branchIds: [],
    });
    await call(routes, fake, actorAs('branch_manager'), {
      method: 'POST',
      url: `/students/${RECORD}/assign`,
      body: { counsellorMemberId: OTHER_MEMBER },
    });
    expect(fake.tenant.visaCase?.updateMany).toHaveBeenCalledWith({
      where: { studentId: RECORD },
      data: {
        branchId: undefined,
        counsellorMemberId: OTHER_MEMBER,
        documentationOfficerMemberId: undefined,
      },
    });
  });
});

describe('GET /students/:studentId/timeline', () => {
  it('merges events, stage changes and notes newest first', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.auditEvent?.findMany?.mockResolvedValue([
      {
        id: '000000000000000000000001',
        action: 'student.create',
        actorUserId: 'bbbbbbbbbbbbbbbbbbbbbbbb',
        actorKind: 'member',
        occurredAt: NOW,
      },
    ]);
    fake.tenant.studentStageChange?.findMany?.mockResolvedValue([
      {
        id: '000000000000000000000003',
        fromStage: 'onboarding',
        toStage: 'documents',
        changedByMemberId: ME,
        createdAt: NOW,
      },
    ]);
    fake.tenant.note?.findMany?.mockResolvedValue([
      {
        id: '000000000000000000000002',
        kind: 'advice',
        text: 'Synthetic advice',
        authorMemberId: ME,
        createdAt: NOW,
      },
    ]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: `/students/${RECORD}/timeline?limit=2`,
    });
    const body = response.json<{ items: { kind: string }[]; nextCursor: string | null }>();
    expect(body.items.map((item) => item.kind)).toEqual(['stage_change', 'note']);
    expect(body.nextCursor).toBe('000000000000000000000002');
  });
});

describe('/students/search in a support session', () => {
  it('runs, audited as support with the search event, without a membership', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, supportInOrg(), {
      method: 'POST',
      url: '/students/search',
      body: { text: SYNTHETIC.studentName },
    });
    expect(response.statusCode).toBe(200);
    expect(auditActionsOf(fake.tenant)).toEqual(['support.read', 'student.search']);
    expect(fake.tenant.membership?.findFirst).not.toHaveBeenCalled();
    expect(JSON.stringify(fake.tenant.auditEvent?.create?.mock.calls)).not.toContain(
      SYNTHETIC.studentName,
    );
  });
});

describe('a support session on student routes', () => {
  it('reads a student with the owner’s scope, audited as support', async () => {
    const fake = withStudent(fakeWithMember());
    const response = await call(routes, fake, supportInOrg(), {
      method: 'GET',
      url: `/students/${RECORD}`,
    });
    expect(response.statusCode).toBe(200);
    expect(auditActionsOf(fake.tenant)).toEqual(['support.read']);
  });

  it('refuses a reveal of a sensitive field with support_read_only', async () => {
    const fake = withStudent(fakeWithMember());
    const response = await call(routes, fake, supportInOrg(), {
      method: 'POST',
      url: `/students/${RECORD}/reveal/passport-number`,
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: 'support_read_only' } });
    // The refusal is audited; no reveal is.
    expect(auditActionsOf(fake.tenant)).toEqual(['support.refused']);
  });

  it('refuses a change with support_read_only', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, supportInOrg(), {
      method: 'POST',
      url: '/students',
      body: { fullName: SYNTHETIC.studentName },
    });
    expect(response.json()).toMatchObject({ error: { code: 'support_read_only' } });
    expect(fake.tenant.student?.create).not.toHaveBeenCalled();
  });
});
