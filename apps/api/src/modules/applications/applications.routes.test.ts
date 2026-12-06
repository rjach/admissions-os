import { APPLICATION_STAGES } from '@aos/shared';
import { describe, expect, it } from 'vitest';
import { loadPackLibrary } from '../../platform/packs/load-packs';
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
import { applicationRoutes } from './applications.routes';

const NOW = new Date('2026-12-06T10:00:00.000Z');
const PACKS_DIRECTORY = new URL('../../../../../packs', import.meta.url).pathname;
const packs = await loadPackLibrary(PACKS_DIRECTORY);
const routes = applicationRoutes({ clock: () => NOW, packs });

const STUDENT = '111111111111111111111111';
const PROVIDER = '222222222222222222222222';
const DOCUMENT = '333333333333333333333333';
const ITEM = '444444444444444444444444';
const createBody = { providerId: PROVIDER, courseName: 'Synthetic Diploma', intake: '2027-02' };

describeRouteContracts(routes, [
  {
    name: 'GET /applications',
    method: 'GET',
    url: '/applications',
    action: 'application.read',
    invalid: { url: '/applications?stage=SYNTHETIC-STAGE', echo: 'SYNTHETIC-STAGE' },
  },
  {
    name: 'GET /applications/stages',
    method: 'GET',
    url: '/applications/stages',
    action: 'application.read',
    invalid: { url: '/applications/stages?destinationCountry=SYNTH-XX', echo: 'SYNTH-XX' },
  },
  {
    name: 'GET /students/:studentId/applications',
    method: 'GET',
    url: `/students/${RECORD}/applications`,
    action: 'application.read',
    invalid: { url: '/students/SYNTHETIC-S/applications', echo: 'SYNTHETIC-S' },
    readsRecord: true,
  },
  {
    name: 'GET /applications/:applicationId',
    method: 'GET',
    url: `/applications/${RECORD}`,
    action: 'application.read',
    invalid: { url: '/applications/SYNTHETIC-A', echo: 'SYNTHETIC-A' },
    readsRecord: true,
  },
  {
    name: 'GET /applications/:applicationId/history',
    method: 'GET',
    url: `/applications/${RECORD}/history`,
    action: 'application.read',
    invalid: { url: `/applications/${RECORD}/history?limit=SYNTH-L`, echo: 'SYNTH-L' },
    readsRecord: true,
  },
  {
    name: 'GET /applications/:applicationId/pack',
    method: 'GET',
    url: `/applications/${RECORD}/pack`,
    action: 'application.pack_read',
    invalid: { url: '/applications/SYNTHETIC-A/pack', echo: 'SYNTHETIC-A' },
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/applications',
    method: 'POST',
    url: `/students/${RECORD}/applications`,
    action: 'application.create',
    body: createBody,
    invalid: { body: { ...createBody, orgId: ORG }, echo: ORG },
    readsRecord: true,
  },
  {
    name: 'PATCH /applications/:applicationId',
    method: 'PATCH',
    url: `/applications/${RECORD}`,
    action: 'application.update',
    body: { externalReference: 'SYNTHETIC-REF-1' },
    invalid: { body: { intake: 'SYNTHETIC-INTAKE' }, echo: 'SYNTHETIC-INTAKE' },
    readsRecord: true,
  },
  {
    name: 'POST /applications/:applicationId/stage',
    method: 'POST',
    url: `/applications/${RECORD}/stage`,
    action: 'application.stage_change',
    body: { stage: 'submitted' },
    invalid: { body: { stage: 'SYNTHETIC-STAGE' }, echo: 'SYNTHETIC-STAGE' },
    readsRecord: true,
  },
]);

const openProvider = {
  id: PROVIDER,
  name: 'Synthetic Institute',
  destinationCountry: 'AU',
  archivedAt: null,
  registrationStatus: 'registered',
  registrationCheckedOn: '2026-12-01',
  agreementStartsOn: '2026-01-01',
  agreementEndsOn: null,
  portalUrl: 'https://portal.synthetic.invalid',
  registrationCode: 'SYNTH01',
};

/** A student in scope at the given stage, with both student gates passed. */
function studentReady(fake: Fake, stage = 'applications'): void {
  fake.tenant.student?.findFirst?.mockResolvedValue({
    id: STUDENT,
    branchId: BRANCH,
    stage,
    leadId: null,
  });
  fake.tenant.student?.findUniqueOrThrow?.mockResolvedValue({
    counsellorMemberId: ME,
    documentationOfficerMemberId: null,
  });
  fake.tenant.serviceAgreement?.count?.mockResolvedValue(1);
  fake.tenant.fileApproval?.count?.mockResolvedValue(1);
  fake.tenant.provider?.findUnique?.mockResolvedValue(openProvider);
  fake.tenant.application?.create?.mockResolvedValue({ id: RECORD });
}

const create = (fake: Fake, role: 'owner' | 'counsellor' = 'counsellor') =>
  call(routes, fake, actorAs(role), {
    method: 'POST',
    url: `/students/${STUDENT}/applications`,
    body: createBody,
  });

describe('POST /students/:studentId/applications', () => {
  it('creates the application in preparing, records the stage and audits it', async () => {
    const fake = fakeWithMember();
    studentReady(fake);
    const response = await create(fake);
    expect(response.json()).toEqual({ applicationId: RECORD, studentId: STUDENT });
    expect(fake.tenant.application?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orgId: ORG,
          stage: 'preparing',
          branchId: BRANCH,
          counsellorMemberId: ME,
          destinationCountry: 'AU',
        }) as unknown,
      }),
    );
    expect(fake.tenant.applicationStageChange?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ fromStage: null, toStage: 'preparing' }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['application.create']);
  });

  it.each(['onboarding', 'documents', 'visa', 'withdrawn'])(
    'refuses a student at the %s stage',
    async (stage) => {
      const fake = fakeWithMember();
      studentReady(fake, stage);
      const response = await create(fake);
      expect(response.json()).toMatchObject({
        error: { code: 'conflict', issues: [{ path: 'student_stage', message: stage }] },
      });
      expect(fake.tenant.application?.create).not.toHaveBeenCalled();
    },
  );

  it('refuses when the file approval no longer counts', async () => {
    const fake = fakeWithMember();
    studentReady(fake);
    fake.tenant.fileApproval?.count?.mockResolvedValue(0);
    const response = await create(fake);
    expect(response.json()).toMatchObject({
      error: { code: 'conflict', issues: [{ path: 'gate', message: 'file_approval' }] },
    });
    expect(fake.tenant.application?.create).not.toHaveBeenCalled();
  });

  it.each<[string, Record<string, unknown>, string[]]>([
    [
      'with no registration check',
      { registrationStatus: null, registrationCheckedOn: null },
      ['registration_missing'],
    ],
    [
      'found not registered',
      { registrationStatus: 'not_registered' },
      ['registration_not_registered'],
    ],
    [
      'checked more than 30 days ago',
      { registrationCheckedOn: '2026-11-05' },
      ['registration_out_of_date'],
    ],
    ['with no agreement in force', { agreementEndsOn: '2026-12-05' }, ['agreement_not_in_force']],
    ['that is archived', { archivedAt: NOW }, ['provider_archived']],
  ])('refuses a provider %s', async (_label, change, gates) => {
    const fake = fakeWithMember();
    studentReady(fake);
    fake.tenant.provider?.findUnique?.mockResolvedValue({ ...openProvider, ...change });
    const response = await create(fake);
    expect(response.json()).toMatchObject({
      error: {
        code: 'conflict',
        issues: gates.map((gate) => ({ path: 'provider_gate', message: gate })),
      },
    });
    expect(fake.tenant.application?.create).not.toHaveBeenCalled();
  });

  it('answers not_found for a provider it cannot load, as for another organisation', async () => {
    const fake = fakeWithMember();
    studentReady(fake);
    fake.tenant.provider?.findUnique?.mockResolvedValue(null);
    const response = await create(fake);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});

/** An application in scope at the given stage. */
function applicationAt(fake: Fake, stage: string): void {
  fake.tenant.application?.findUnique?.mockResolvedValue({
    id: RECORD,
    studentId: STUDENT,
    providerId: PROVIDER,
    stage,
  });
  fake.tenant.student?.count?.mockResolvedValue(1);
  fake.tenant.provider?.findUnique?.mockResolvedValue(openProvider);
}

const move = (
  fake: Fake,
  stage: string,
  role: 'counsellor' | 'documentation_officer' = 'counsellor',
) =>
  call(routes, fake, actorAs(role), {
    method: 'POST',
    url: `/applications/${RECORD}/stage`,
    body: { stage },
  });

describe('POST /applications/:applicationId/stage', () => {
  it('records a submission once the provider gate is open, and audits it', async () => {
    const fake = fakeWithMember();
    applicationAt(fake, 'preparing');
    const response = await move(fake, 'submitted');
    expect(response.json()).toEqual({ applicationId: RECORD, studentId: STUDENT });
    expect(fake.tenant.application?.updateMany).toHaveBeenCalledWith({
      where: { id: RECORD, stage: 'preparing' },
      data: { stage: 'submitted', stageChangedAt: NOW },
    });
    expect(fake.tenant.applicationStageChange?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ fromStage: 'preparing', toStage: 'submitted' }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['application.stage_change']);
  });

  it('refuses a submission when the registration check went out of date', async () => {
    const fake = fakeWithMember();
    applicationAt(fake, 'preparing');
    fake.tenant.provider?.findUnique?.mockResolvedValue({
      ...openProvider,
      registrationCheckedOn: '2026-10-01',
    });
    const response = await move(fake, 'submitted');
    expect(response.json()).toMatchObject({
      error: {
        code: 'conflict',
        issues: [{ path: 'provider_gate', message: 'registration_out_of_date' }],
      },
    });
    expect(fake.tenant.application?.updateMany).not.toHaveBeenCalled();
  });

  it('does not check the provider gate for a move after submission', async () => {
    const fake = fakeWithMember();
    applicationAt(fake, 'submitted');
    fake.tenant.provider?.findUnique?.mockResolvedValue({ ...openProvider, archivedAt: NOW });
    const response = await move(fake, 'conditional_offer', 'documentation_officer');
    expect(response.statusCode).toBe(200);
  });

  it.each<[string, string, 'counsellor' | 'documentation_officer']>([
    ['preparing', 'coe_issued', 'counsellor'],
    ['preparing', 'submitted', 'documentation_officer'],
    ['rejected_by_provider', 'preparing', 'counsellor'],
  ])('refuses %s -> %s for a %s', async (from, to, role) => {
    const fake = fakeWithMember();
    applicationAt(fake, from);
    const response = await move(fake, to, role);
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('refuses when someone else moved it meanwhile', async () => {
    const fake = fakeWithMember();
    applicationAt(fake, 'submitted');
    fake.tenant.application?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await move(fake, 'provider_gs_check');
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('answers not_found when the student is outside the person’s scope', async () => {
    const fake = fakeWithMember();
    applicationAt(fake, 'preparing');
    fake.tenant.student?.count?.mockResolvedValue(0);
    const response = await move(fake, 'submitted');
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('GET /applications', () => {
  it('limits a counsellor’s board to the students they counsel', async () => {
    const fake = fakeWithMember();
    await call(routes, fake, actorAs('counsellor'), {
      method: 'GET',
      url: '/applications?stage=submitted',
    });
    expect(fake.tenant.application?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ counsellorMemberId: ME }, { stage: 'submitted' }] },
      }),
    );
  });

  it('returns list items with the student and provider names and nothing else', async () => {
    const fake = fakeWithMember();
    fake.tenant.application?.findMany?.mockResolvedValue([
      {
        id: RECORD,
        studentId: STUDENT,
        providerId: PROVIDER,
        courseName: 'Synthetic Diploma',
        intake: '2027-02',
        stage: 'submitted',
        counsellorMemberId: null,
        stageChangedAt: NOW,
        updatedAt: NOW,
        externalReference: 'SYNTHETIC-REF-LEAK',
      },
    ]);
    fake.tenant.student?.findMany?.mockResolvedValue([
      { id: STUDENT, fullName: SYNTHETIC.studentName },
    ]);
    fake.tenant.provider?.findMany?.mockResolvedValue([
      { id: PROVIDER, name: 'Synthetic Institute' },
    ]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/applications',
    });
    expect(response.json()).toEqual({
      items: [
        {
          id: RECORD,
          student: { id: STUDENT, fullName: SYNTHETIC.studentName },
          provider: { id: PROVIDER, name: 'Synthetic Institute' },
          courseName: 'Synthetic Diploma',
          intake: '2027-02',
          stage: 'submitted',
          counsellor: null,
          stageChangedAt: NOW.toISOString(),
          updatedAt: NOW.toISOString(),
        },
      ],
      nextCursor: null,
    });
  });
});

describe('GET /applications/stages', () => {
  it('names every stage from the Australia pack, with counts', async () => {
    const fake = fakeWithMember();
    fake.tenant.application?.groupBy?.mockResolvedValue([
      { stage: 'submitted', _count: { _all: 3 } },
    ]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/applications/stages',
    });
    const body = response.json<{
      pack: { code: string };
      stages: { code: string; name: string; count: number }[];
    }>();
    expect(body.pack.code).toBe('au');
    expect(body.stages.map((stage) => stage.code)).toEqual([...APPLICATION_STAGES]);
    expect(body.stages.find((stage) => stage.code === 'submitted')).toMatchObject({
      name: 'Submitted',
      count: 3,
    });
  });
});

describe('the Australia pack', () => {
  it('lists exactly the application stages the state machine knows', () => {
    const stages = packs.countries
      .get('au')
      ?.stages.filter((stage) => stage.track === 'application')
      .map((stage) => stage.code);
    expect(stages).toEqual([...APPLICATION_STAGES]);
  });
});

describe('GET /applications/:applicationId/pack', () => {
  function packReady(fake: Fake): void {
    applicationAt(fake, 'preparing');
    fake.tenant.application?.findUniqueOrThrow?.mockResolvedValue({
      courseName: 'Synthetic Diploma',
      courseCode: null,
      intake: '2027-02',
      externalReference: null,
    });
    fake.tenant.student?.findUniqueOrThrow?.mockResolvedValue({
      fullName: SYNTHETIC.studentName,
      email: SYNTHETIC.email,
      phone: '9800000000',
      dateOfBirthSealed: 'sealed-value',
      passportNumberSealed: null,
    });
    fake.tenant.provider?.findUniqueOrThrow?.mockResolvedValue(openProvider);
    fake.tenant.fileApproval?.count?.mockResolvedValue(1);
    fake.tenant.checklistItem?.findMany?.mockResolvedValue([
      {
        id: ITEM,
        documentType: 'np.passport',
        nameEn: 'Passport',
        status: 'approved',
        currentDocumentId: DOCUMENT,
      },
      {
        id: '555555555555555555555555',
        documentType: 'np.citizenship',
        nameEn: 'Citizenship certificate',
        status: 'in_review',
        currentDocumentId: '666666666666666666666666',
      },
    ]);
    fake.tenant.document?.findMany?.mockResolvedValue([
      { id: DOCUMENT, format: 'pdf', pages: 2, bytes: 1000 },
    ]);
  }

  const readPack = (fake: Fake) =>
    call(routes, fake, actorAs('counsellor'), {
      method: 'GET',
      url: `/applications/${RECORD}/pack`,
    });

  it('never sends a sensitive value, only whether it is recorded', async () => {
    const fake = fakeWithMember();
    packReady(fake);
    const body = (await readPack(fake)).json<{
      fields: { key: string; value: string | null; sensitive: boolean; isSet: boolean }[];
    }>();
    expect(body.fields.find((field) => field.key === 'student.date_of_birth')).toEqual({
      key: 'student.date_of_birth',
      value: null,
      sensitive: true,
      isSet: true,
    });
    expect(body.fields.find((field) => field.key === 'student.passport_number')).toMatchObject({
      value: null,
      isSet: false,
    });
    expect(JSON.stringify(body)).not.toContain('sealed-value');
  });

  it('lists approved documents with file names free of personal data, and what is outstanding', async () => {
    const fake = fakeWithMember();
    packReady(fake);
    const body = (await readPack(fake)).json<{
      documents: { documentId: string; fileName: string }[];
      outstanding: { documentType: string }[];
      fileApproved: boolean;
    }>();
    expect(body.documents).toEqual([
      expect.objectContaining({ documentId: DOCUMENT, fileName: '01-np-passport.pdf' }),
    ]);
    expect(body.outstanding.map((item) => item.documentType)).toEqual(['np.citizenship']);
    expect(body.fileApproved).toBe(true);
    expect(JSON.stringify(body.documents)).not.toContain(SYNTHETIC.studentName);
  });

  it('asks only for current files of the approved items', async () => {
    const fake = fakeWithMember();
    packReady(fake);
    await readPack(fake);
    expect(fake.tenant.document?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: [DOCUMENT] }, studentId: STUDENT, status: 'current' },
      }),
    );
  });
});
