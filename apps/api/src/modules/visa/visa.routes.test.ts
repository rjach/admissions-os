import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { VISA_STAGES } from '@aos/shared';
import { describe, expect, it } from 'vitest';
import { deriveFieldKey, openField, sealField } from '../../platform/field-encryption';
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
  OTHER_MEMBER,
  RECORD,
  type Fake,
} from '../../test/route-contract';
import { SYNTHETIC } from '../../test/synthetic';
import { visaRoutes } from './visa.routes';

const NOW = new Date('2026-12-06T10:00:00.000Z');
const PACKS_DIRECTORY = fileURLToPath(new URL('../../../../../packs', import.meta.url));
const packs = await loadPackLibrary(PACKS_DIRECTORY);
const fieldKey = deriveFieldKey(randomBytes(32));
const routes = visaRoutes({ clock: () => NOW, packs, fieldKey });
const AU_VERSION = packs.countries.get('au')?.manifest.version ?? '';

const STUDENT = '111111111111111111111111';
const APPLICATION = '222222222222222222222222';
const TASK = '333333333333333333333333';
const OFFICER = '444444444444444444444444';

describeRouteContracts(routes, [
  {
    name: 'GET /visa-cases',
    method: 'GET',
    url: '/visa-cases',
    action: 'visa.read',
    invalid: { url: '/visa-cases?stage=SYNTHETIC-STAGE', echo: 'SYNTHETIC-STAGE' },
  },
  {
    name: 'GET /visa-cases/stages',
    method: 'GET',
    url: '/visa-cases/stages',
    action: 'visa.read',
    invalid: { url: '/visa-cases/stages?destinationCountry=SYNTH-XX', echo: 'SYNTH-XX' },
  },
  {
    name: 'GET /visa-cases/:visaCaseId',
    method: 'GET',
    url: `/visa-cases/${RECORD}`,
    action: 'visa.read',
    invalid: { url: '/visa-cases/SYNTHETIC-V', echo: 'SYNTHETIC-V' },
    readsRecord: true,
  },
  {
    name: 'GET /visa-cases/:visaCaseId/history',
    method: 'GET',
    url: `/visa-cases/${RECORD}/history`,
    action: 'visa.read',
    invalid: { url: `/visa-cases/${RECORD}/history?limit=SYNTH-L`, echo: 'SYNTH-L' },
    readsRecord: true,
  },
  {
    name: 'POST /applications/:applicationId/visa-case',
    method: 'POST',
    url: `/applications/${RECORD}/visa-case`,
    action: 'visa.update',
    invalid: { url: '/applications/SYNTHETIC-A/visa-case', echo: 'SYNTHETIC-A' },
    readsRecord: true,
  },
  {
    name: 'PATCH /visa-cases/:visaCaseId',
    method: 'PATCH',
    url: `/visa-cases/${RECORD}`,
    action: 'visa.update',
    body: { biometricsOn: '2026-12-01' },
    invalid: {
      body: { coe: { number: 'SYNTHETIC-COE-000', orgId: ORG } },
      echo: 'SYNTHETIC-COE-000',
    },
    readsRecord: true,
  },
  {
    name: 'POST /visa-cases/:visaCaseId/stage',
    method: 'POST',
    url: `/visa-cases/${RECORD}/stage`,
    action: 'visa.stage_change',
    body: { stage: 'oshc_arranged' },
    invalid: { body: { stage: 'SYNTHETIC-STAGE' }, echo: 'SYNTHETIC-STAGE' },
    readsRecord: true,
  },
  {
    name: 'POST /visa-cases/:visaCaseId/reveal/health-examination',
    method: 'POST',
    url: `/visa-cases/${RECORD}/reveal/health-examination`,
    action: 'visa.reveal_sensitive',
    invalid: { url: '/visa-cases/SYNTHETIC-V/reveal/health-examination', echo: 'SYNTHETIC-V' },
    readsRecord: true,
  },
  {
    name: 'POST /visa-cases/:visaCaseId/reveal/refusal',
    method: 'POST',
    url: `/visa-cases/${RECORD}/reveal/refusal`,
    action: 'visa.reveal_sensitive',
    invalid: { url: '/visa-cases/SYNTHETIC-V/reveal/refusal', echo: 'SYNTHETIC-V' },
    readsRecord: true,
  },
  {
    name: 'POST /visa-cases/:visaCaseId/funds-worksheet/read',
    method: 'POST',
    url: `/visa-cases/${RECORD}/funds-worksheet/read`,
    action: 'funds_worksheet.read',
    invalid: { url: '/visa-cases/SYNTHETIC-V/funds-worksheet/read', echo: 'SYNTHETIC-V' },
    readsRecord: true,
  },
  {
    name: 'PUT /visa-cases/:visaCaseId/funds-worksheet',
    method: 'PUT',
    url: `/visa-cases/${RECORD}/funds-worksheet`,
    action: 'funds_worksheet.write',
    body: {
      partnerCount: 0,
      childCount: 0,
      tuitionFirstYearAudMinor: 0,
      travelAudMinor: 0,
      evidence: [],
    },
    invalid: {
      body: {
        partnerCount: 0,
        childCount: 0,
        tuitionFirstYearAudMinor: 'SYNTH-AMOUNT',
        travelAudMinor: 0,
        evidence: [],
      },
      echo: 'SYNTH-AMOUNT',
    },
    readsRecord: true,
  },
]);

type Role = Parameters<typeof actorAs>[0];

/** A visa case in scope at the given stage. */
function caseAt(
  fake: Fake,
  stage: string,
  scope: { documentationOfficerMemberId?: string | null; counsellorMemberId?: string | null } = {},
): void {
  fake.tenant.visaCase?.findUnique?.mockResolvedValue({
    id: RECORD,
    studentId: STUDENT,
    applicationId: APPLICATION,
    stage,
    counsellorMemberId: scope.counsellorMemberId ?? ME,
    documentationOfficerMemberId: scope.documentationOfficerMemberId ?? null,
  });
  fake.tenant.student?.count?.mockResolvedValue(1);
}

const move = (fake: Fake, body: Record<string, unknown>, role: Role = 'documentation_officer') =>
  call(routes, fake, actorAs(role), { method: 'POST', url: `/visa-cases/${RECORD}/stage`, body });

const SEALED_HEALTH = 'sealed-health';

/** The records the lodge gate reads, all present, and a covering worksheet on the current pack. */
function gatesOpen(fake: Fake): void {
  fake.tenant.visaCase?.findUniqueOrThrow?.mockResolvedValue({
    id: RECORD,
    studentId: STUDENT,
    destinationCountry: 'AU',
    oshcProviderName: 'Synthetic Cover',
    healthExaminationSealed: SEALED_HEALTH,
    biometricsOn: '2026-12-01',
    lodgedOn: null,
  });
  fake.tenant.fileApproval?.count?.mockResolvedValue(1);
  fake.tenant.fundsWorksheet?.findFirst?.mockResolvedValue({
    fundsStatus: 'covered',
    packVersion: AU_VERSION,
    evidenceDocumentIds: [OFFICER],
  });
  fake.tenant.document?.count?.mockResolvedValue(1);
}

describe('POST /applications/:applicationId/visa-case', () => {
  function applicationAt(fake: Fake, stage: string): void {
    fake.tenant.application?.findUnique?.mockResolvedValue({
      id: APPLICATION,
      studentId: STUDENT,
      providerId: RECORD,
      stage,
    });
    fake.tenant.student?.count?.mockResolvedValue(1);
    fake.tenant.application?.findUniqueOrThrow?.mockResolvedValue({ destinationCountry: 'AU' });
    fake.tenant.student?.findUniqueOrThrow?.mockResolvedValue({
      branchId: BRANCH,
      counsellorMemberId: ME,
      documentationOfficerMemberId: OFFICER,
    });
    fake.tenant.visaCase?.create?.mockResolvedValue({ id: RECORD });
  }

  const openCase = (fake: Fake) =>
    call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `/applications/${APPLICATION}/visa-case`,
    });

  it('opens a case at evidence gathering with the pack version and the student’s scope', async () => {
    const fake = fakeWithMember();
    applicationAt(fake, 'coe_issued');
    const response = await openCase(fake);
    expect(response.json()).toEqual({ visaCaseId: RECORD, studentId: STUDENT });
    expect(fake.tenant.visaCase?.create).toHaveBeenCalledWith({
      data: {
        orgId: ORG,
        applicationId: APPLICATION,
        studentId: STUDENT,
        studentSlot: STUDENT,
        destinationCountry: 'AU',
        packCode: 'au',
        packVersion: AU_VERSION,
        stage: 'evidence_gathering',
        stageChangedAt: NOW,
        branchId: BRANCH,
        counsellorMemberId: ME,
        documentationOfficerMemberId: OFFICER,
        openedByMemberId: ME,
      },
      select: { id: true },
    });
    expect(fake.tenant.visaStageChange?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          fromStage: null,
          toStage: 'evidence_gathering',
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['visa_case.open']);
  });

  it.each(['accepted_deposit_paid', 'withdrawn', 'preparing'])(
    'refuses an application at %s',
    async (stage) => {
      const fake = fakeWithMember();
      applicationAt(fake, stage);
      const response = await openCase(fake);
      expect(response.json()).toMatchObject({
        error: { code: 'conflict', issues: [{ path: 'application_stage', message: stage }] },
      });
      expect(fake.tenant.visaCase?.create).not.toHaveBeenCalled();
    },
  );

  it('refuses when the application or the student already has an open case', async () => {
    const fake = fakeWithMember();
    applicationAt(fake, 'coe_issued');
    fake.tenant.visaCase?.count?.mockResolvedValue(1);
    const response = await openCase(fake);
    expect(response.json()).toMatchObject({
      error: { code: 'conflict', issues: [{ path: 'visa_case', message: 'open_case_exists' }] },
    });
    expect(fake.tenant.visaCase?.count).toHaveBeenCalledWith({
      where: { OR: [{ applicationId: APPLICATION }, { studentSlot: STUDENT }] },
    });
  });

  it('answers conflict when a case was opened at the same moment', async () => {
    const fake = fakeWithMember();
    applicationAt(fake, 'coe_issued');
    fake.tenant.visaCase?.create?.mockRejectedValue(
      Object.assign(new Error('dup'), { code: 'P2002' }),
    );
    const response = await openCase(fake);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });
});

describe('POST /visa-cases/:visaCaseId/stage: preparation', () => {
  it.each([
    ['evidence_gathering', 'health_examination'],
    ['health_examination', 'oshc_arranged'],
    ['biometrics', 'evidence_gathering'],
  ])('moves freely from %s to %s, records it and audits it', async (from, to) => {
    const fake = fakeWithMember();
    caseAt(fake, from);
    const response = await move(fake, { stage: to }, 'counsellor');
    expect(response.json()).toEqual({ visaCaseId: RECORD, studentId: STUDENT });
    expect(fake.tenant.visaCase?.updateMany).toHaveBeenCalledWith({
      where: { id: RECORD, stage: from },
      data: { stage: to, stageChangedAt: NOW },
    });
    expect(fake.tenant.visaStageChange?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ fromStage: from, toStage: to }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['visa_case.stage_change']);
  });

  it('refuses a move the machine does not list', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'evidence_gathering');
    const response = await move(fake, { stage: 'lodged' }, 'owner');
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('refuses when someone else moved it meanwhile', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'evidence_gathering');
    fake.tenant.visaCase?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await move(fake, { stage: 'biometrics' });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('answers not_found when the student is outside the person’s scope', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'evidence_gathering');
    fake.tenant.student?.count?.mockResolvedValue(0);
    const response = await move(fake, { stage: 'biometrics' });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('POST /visa-cases/:visaCaseId/stage: ready to lodge', () => {
  it.each<Role>(['documentation_officer', 'branch_manager', 'owner'])(
    'lets a %s sign the file off when every gate is open',
    async (role) => {
      const fake = fakeWithMember();
      caseAt(fake, 'biometrics');
      gatesOpen(fake);
      const response = await move(fake, { stage: 'ready_to_lodge' }, role);
      expect(response.statusCode).toBe(200);
      expect(auditActionsOf(fake.tenant)).toEqual(['visa_case.stage_change']);
    },
  );

  it('refuses a counsellor even when every gate is open', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'biometrics');
    gatesOpen(fake);
    const response = await move(fake, { stage: 'ready_to_lodge' }, 'counsellor');
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });

  it.each<[string, (fake: Fake) => void, string[]]>([
    [
      'no active file approval',
      (fake) => fake.tenant.fileApproval?.count?.mockResolvedValue(0),
      ['file_approval_missing'],
    ],
    [
      'no OSHC, health examination or biometrics',
      (fake) =>
        fake.tenant.visaCase?.findUniqueOrThrow?.mockResolvedValue({
          id: RECORD,
          studentId: STUDENT,
          destinationCountry: 'AU',
          oshcProviderName: null,
          healthExaminationSealed: null,
          biometricsOn: null,
        }),
      ['oshc_missing', 'health_examination_missing', 'biometrics_missing'],
    ],
    [
      'no saved worksheet',
      (fake) => fake.tenant.fundsWorksheet?.findFirst?.mockResolvedValue(null),
      ['funds_worksheet_missing'],
    ],
    [
      'a worksheet with NPR evidence and no rate',
      (fake) =>
        fake.tenant.fundsWorksheet?.findFirst?.mockResolvedValue({
          fundsStatus: 'rate_missing',
          packVersion: AU_VERSION,
          evidenceDocumentIds: [],
        }),
      ['funds_rate_missing'],
    ],
    [
      'a worksheet with a shortfall',
      (fake) =>
        fake.tenant.fundsWorksheet?.findFirst?.mockResolvedValue({
          fundsStatus: 'shortfall',
          packVersion: AU_VERSION,
          evidenceDocumentIds: [],
        }),
      ['funds_shortfall'],
    ],
    [
      'an evidence document no longer approved',
      (fake) => fake.tenant.document?.count?.mockResolvedValue(0),
      ['funds_evidence_changed'],
    ],
    [
      'a worksheet saved on an older pack version',
      (fake) =>
        fake.tenant.fundsWorksheet?.findFirst?.mockResolvedValue({
          fundsStatus: 'covered',
          packVersion: '0.0.0',
          evidenceDocumentIds: [],
        }),
      ['funds_pack_changed'],
    ],
  ])('refuses with %s, naming each closed gate', async (_label, close, gates) => {
    const fake = fakeWithMember();
    caseAt(fake, 'biometrics');
    gatesOpen(fake);
    close(fake);
    const response = await move(fake, { stage: 'ready_to_lodge' });
    expect(response.json()).toMatchObject({
      error: {
        code: 'conflict',
        issues: gates.map((gate) => ({ path: 'visa_gate', message: gate })),
      },
    });
    expect(fake.tenant.visaCase?.updateMany).not.toHaveBeenCalled();
  });

  it('checks that the evidence documents are still approved documents of this student', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'biometrics');
    gatesOpen(fake);
    await move(fake, { stage: 'ready_to_lodge' });
    expect(fake.tenant.document?.count).toHaveBeenCalledWith({
      where: {
        id: { in: [OFFICER] },
        studentId: STUDENT,
        purpose: 'checklist',
        status: 'current',
        decision: 'approved',
      },
    });
  });
});

describe('POST /visa-cases/:visaCaseId/stage: after sign-off', () => {
  it('records the lodgement date and reference with the move to lodged', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'ready_to_lodge');
    await move(fake, {
      stage: 'lodged',
      lodgement: { lodgedOn: '2026-12-05', reference: 'SYNTHETIC-TRN-000' },
    });
    expect(fake.tenant.visaCase?.updateMany).toHaveBeenCalledWith({
      where: { id: RECORD, stage: 'ready_to_lodge' },
      data: {
        lodgedOn: '2026-12-05',
        lodgementReference: 'SYNTHETIC-TRN-000',
        stage: 'lodged',
        stageChangedAt: NOW,
      },
    });
  });

  it('refuses the first lodgement without its date and reference', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'ready_to_lodge');
    fake.tenant.visaCase?.findUniqueOrThrow?.mockResolvedValue({ lodgedOn: null });
    const response = await move(fake, { stage: 'lodged' });
    expect(response.json()).toMatchObject({
      error: { code: 'invalid_input', issues: [{ path: 'body.lodgement' }] },
    });
  });

  it('returns to lodged after further information without asking again', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'further_information_requested');
    fake.tenant.visaCase?.findUniqueOrThrow?.mockResolvedValue({ lodgedOn: '2026-12-05' });
    const response = await move(fake, { stage: 'lodged' });
    expect(response.statusCode).toBe(200);
  });

  it('refuses a lodgement date in the future', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'ready_to_lodge');
    const response = await move(fake, {
      stage: 'lodged',
      lodgement: { lodgedOn: '2026-12-07', reference: 'SYNTHETIC-TRN-000' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
  });

  it('creates a task for the documentation officer with the request-for-information deadline', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'lodged', { documentationOfficerMemberId: OFFICER });
    fake.tenant.membership?.findMany?.mockResolvedValue([{ id: OFFICER }, { id: ME }]);
    fake.tenant.student?.findFirst?.mockResolvedValue({
      id: STUDENT,
      branchId: BRANCH,
      stage: 'visa',
      leadId: null,
    });
    fake.tenant.membership?.findUnique?.mockResolvedValue({
      id: OFFICER,
      role: 'documentation_officer',
      status: 'active',
      branchIds: [BRANCH],
    });
    fake.tenant.task?.create?.mockResolvedValue({ id: TASK });
    await move(fake, { stage: 'further_information_requested', dueOn: '2026-12-20' });
    expect(fake.tenant.task?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          assigneeMemberId: OFFICER,
          studentId: STUDENT,
          dueAt: new Date('2026-12-20T00:00:00.000Z'),
          title: 'Answer the visa request for further information',
        }) as unknown,
      }),
    );
    expect(fake.tenant.visaCase?.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          furtherInformationDueOn: '2026-12-20',
          furtherInformationTaskId: TASK,
        }) as unknown,
      }),
    );
  });

  it('gives the task to the counsellor when there is no documentation officer', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'lodged', {
      documentationOfficerMemberId: null,
      counsellorMemberId: OTHER_MEMBER,
    });
    fake.tenant.membership?.findMany?.mockResolvedValue([{ id: OTHER_MEMBER }]);
    fake.tenant.student?.findFirst?.mockResolvedValue({
      id: STUDENT,
      branchId: BRANCH,
      stage: 'visa',
      leadId: null,
    });
    fake.tenant.membership?.findUnique?.mockResolvedValue({
      id: OTHER_MEMBER,
      role: 'counsellor',
      status: 'active',
      branchIds: [BRANCH],
    });
    fake.tenant.task?.create?.mockResolvedValue({ id: TASK });
    await move(fake, { stage: 'further_information_requested', dueOn: '2026-12-20' });
    expect(fake.tenant.task?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ assigneeMemberId: OTHER_MEMBER }) as unknown,
      }),
    );
  });

  it('records a grant, and frees the student for a new case', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'lodged');
    await move(fake, {
      stage: 'granted',
      grantedOn: '2026-12-06',
      visaExpiresOn: '2029-03-15',
      conditions: 'Synthetic condition 8202',
    });
    expect(fake.tenant.visaCase?.updateMany).toHaveBeenCalledWith({
      where: { id: RECORD, stage: 'lodged' },
      data: {
        grantedOn: '2026-12-06',
        visaExpiresOn: '2029-03-15',
        grantConditions: 'Synthetic condition 8202',
        stage: 'granted',
        stageChangedAt: NOW,
        studentSlot: RECORD,
      },
    });
  });

  it('seals a refusal: the categories never reach the database in clear', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'lodged');
    await move(fake, {
      stage: 'refused',
      decidedOn: '2026-12-06',
      categories: ['financial_capacity'],
    });
    const call0 = fake.tenant.visaCase?.updateMany?.mock.calls[0]?.[0] as {
      data: { refusalSealed: string; studentSlot: string };
    };
    expect(JSON.stringify(call0)).not.toContain('financial_capacity');
    expect(call0.data.studentSlot).toBe(RECORD);
    const opened = openField(fieldKey, call0.data.refusalSealed, {
      orgId: ORG,
      model: 'VisaCase',
      field: 'refusal',
    });
    expect(JSON.parse(opened)).toEqual({
      decidedOn: '2026-12-06',
      categories: ['financial_capacity'],
    });
  });

  it('never changes the student’s own stage', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'lodged');
    await move(fake, { stage: 'granted', grantedOn: '2026-12-06', visaExpiresOn: '2029-03-15' });
    expect(fake.tenant.student?.update).not.toHaveBeenCalled();
    expect(fake.tenant.student?.updateMany).not.toHaveBeenCalled();
  });

  it.each(['granted', 'refused', 'withdrawn'])('refuses any move from %s', async (stage) => {
    const fake = fakeWithMember();
    caseAt(fake, stage);
    const response = await move(fake, { stage: 'evidence_gathering' }, 'owner');
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });
});

describe('PATCH /visa-cases/:visaCaseId', () => {
  const update = (fake: Fake, body: Record<string, unknown>) =>
    call(routes, fake, actorAs('counsellor'), {
      method: 'PATCH',
      url: `/visa-cases/${RECORD}`,
      body,
    });

  it('records the CoE and OSHC, seals the health examination, and audits it', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'evidence_gathering');
    const response = await update(fake, {
      coe: {
        number: 'SYNTHETIC-COE-000',
        courseStartsOn: '2027-02-01',
        courseEndsOn: '2028-12-01',
      },
      oshc: { providerName: 'Synthetic Cover', startsOn: '2027-01-20', endsOn: '2029-03-15' },
      healthExamination: { examinedOn: '2026-12-02', reference: 'SYNTHETIC-HAP-000' },
    });
    expect(response.json()).toEqual({ visaCaseId: RECORD, studentId: STUDENT });
    const data = (
      fake.tenant.visaCase?.update?.mock.calls[0]?.[0] as { data: Record<string, unknown> }
    ).data;
    expect(data).toMatchObject({
      coeNumber: 'SYNTHETIC-COE-000',
      courseStartsOn: '2027-02-01',
      oshcProviderName: 'Synthetic Cover',
      biometricsOn: undefined,
    });
    expect(JSON.stringify(data)).not.toContain('SYNTHETIC-HAP-000');
    expect(auditActionsOf(fake.tenant)).toEqual(['visa_case.update']);
  });

  it.each(['granted', 'refused', 'withdrawn'])('refuses changes to a case at %s', async (stage) => {
    const fake = fakeWithMember();
    caseAt(fake, stage);
    const response = await update(fake, { biometricsOn: '2026-12-01' });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it.each(['ready_to_lodge', 'lodged'])('refuses clearing a gate record at %s', async (stage) => {
    const fake = fakeWithMember();
    caseAt(fake, stage);
    const response = await update(fake, { oshc: null });
    expect(response.json()).toMatchObject({
      error: { code: 'conflict', issues: [{ path: 'body.oshc', message: 'signed_off' }] },
    });
    expect(fake.tenant.visaCase?.update).not.toHaveBeenCalled();
  });

  it('lets a gate record be corrected after sign-off', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'ready_to_lodge');
    const response = await update(fake, { biometricsOn: '2026-12-02' });
    expect(response.statusCode).toBe(200);
  });

  it('refuses a biometrics date in the future', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'biometrics');
    const response = await update(fake, { biometricsOn: '2027-01-01' });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
  });
});

describe('the reveals', () => {
  it('returns the health examination in clear and audits the read', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'biometrics');
    const sealed = sealField(
      fieldKey,
      JSON.stringify({ examinedOn: '2026-12-02', reference: 'SYNTHETIC-HAP-000' }),
      { orgId: ORG, model: 'VisaCase', field: 'healthExamination' },
    );
    fake.tenant.visaCase?.findUniqueOrThrow?.mockResolvedValue({ healthExaminationSealed: sealed });
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `/visa-cases/${RECORD}/reveal/health-examination`,
    });
    expect(response.json()).toEqual({
      visaCaseId: RECORD,
      healthExamination: { examinedOn: '2026-12-02', reference: 'SYNTHETIC-HAP-000' },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['visa_case.reveal_health_examination']);
  });

  it('returns null for a refusal not recorded, and still audits the read', async () => {
    const fake = fakeWithMember();
    caseAt(fake, 'lodged');
    fake.tenant.visaCase?.findUniqueOrThrow?.mockResolvedValue({ refusalSealed: null });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/visa-cases/${RECORD}/reveal/refusal`,
    });
    expect(response.json()).toEqual({ visaCaseId: RECORD, refusal: null });
    expect(auditActionsOf(fake.tenant)).toEqual(['visa_case.reveal_refusal']);
  });
});

describe('GET /visa-cases/:visaCaseId', () => {
  function detailReady(fake: Fake, stage: string): void {
    caseAt(fake, stage);
    fake.tenant.visaCase?.findUniqueOrThrow?.mockResolvedValue({
      id: RECORD,
      studentId: STUDENT,
      applicationId: APPLICATION,
      stage,
      counsellorMemberId: ME,
      documentationOfficerMemberId: null,
      furtherInformationDueOn: null,
      stageChangedAt: NOW,
      updatedAt: NOW,
      destinationCountry: 'AU',
      branchId: BRANCH,
      packCode: 'au',
      packVersion: AU_VERSION,
      openedByMemberId: ME,
      coeNumber: 'SYNTHETIC-COE-000',
      courseStartsOn: '2027-02-01',
      courseEndsOn: '2028-12-01',
      oshcProviderName: null,
      oshcStartsOn: null,
      oshcEndsOn: null,
      healthExaminationSealed: SEALED_HEALTH,
      biometricsOn: null,
      lodgedOn: null,
      lodgementReference: null,
      furtherInformationTaskId: null,
      grantedOn: null,
      visaExpiresOn: null,
      grantConditions: null,
      refusalSealed: 'sealed-refusal',
      createdAt: NOW,
    });
    fake.tenant.student?.findMany?.mockResolvedValue([
      { id: STUDENT, fullName: SYNTHETIC.studentName },
    ]);
    fake.tenant.application?.findMany?.mockResolvedValue([
      { id: APPLICATION, courseName: 'Synthetic Diploma', intake: '2027-02', providerId: RECORD },
    ]);
    fake.tenant.provider?.findMany?.mockResolvedValue([
      { id: RECORD, name: 'Synthetic Institute' },
    ]);
    fake.tenant.fileApproval?.count?.mockResolvedValue(1);
  }

  const read = (fake: Fake, role: Role = 'documentation_officer') =>
    call(routes, fake, actorAs(role), { method: 'GET', url: `/visa-cases/${RECORD}` });

  it('never sends a sealed value, only whether it is recorded', async () => {
    const fake = fakeWithMember();
    detailReady(fake, 'biometrics');
    const body = (await read(fake)).json<Record<string, unknown>>();
    expect(body.healthExamination).toEqual({ isSet: true });
    expect(body.refusal).toEqual({ isSet: true });
    expect(JSON.stringify(body)).not.toContain('sealed-');
  });

  it('lists the lodge gates still closed while the case is in preparation', async () => {
    const fake = fakeWithMember();
    detailReady(fake, 'biometrics');
    const body = (await read(fake)).json<{ lodgeGates: string[]; nextStages: string[] }>();
    expect(body.lodgeGates).toEqual([
      'oshc_missing',
      'biometrics_missing',
      'funds_worksheet_missing',
    ]);
    expect(body.nextStages).toContain('ready_to_lodge');
  });

  it('does not offer the sign-off to a counsellor', async () => {
    const fake = fakeWithMember();
    detailReady(fake, 'biometrics');
    const body = (await read(fake, 'counsellor')).json<{ nextStages: string[] }>();
    expect(body.nextStages).not.toContain('ready_to_lodge');
  });

  it('sends exactly the schema’s fields', async () => {
    const fake = fakeWithMember();
    detailReady(fake, 'lodged');
    const body = (await read(fake)).json<Record<string, unknown>>();
    expect(Object.keys(body).sort()).toEqual(
      [
        'id',
        'student',
        'application',
        'provider',
        'stage',
        'counsellor',
        'documentationOfficer',
        'furtherInformationDueOn',
        'stageChangedAt',
        'updatedAt',
        'destinationCountry',
        'branchId',
        'pack',
        'coe',
        'oshc',
        'healthExamination',
        'biometricsOn',
        'lodgement',
        'furtherInformation',
        'grant',
        'refusal',
        'openedBy',
        'createdAt',
        'nextStages',
        'lodgeGates',
      ].sort(),
    );
    expect(body.lodgeGates).toEqual([]);
  });
});

describe('GET /visa-cases', () => {
  it.each<[Role, Record<string, unknown>]>([
    ['counsellor', { counsellorMemberId: ME }],
    ['documentation_officer', { documentationOfficerMemberId: ME }],
    ['branch_manager', { branchId: { in: [BRANCH] } }],
    ['owner', {}],
  ])('limits a %s’s board to their scope', async (role, scope) => {
    const fake = fakeWithMember();
    await call(routes, fake, actorAs(role), { method: 'GET', url: '/visa-cases?stage=lodged' });
    expect(fake.tenant.visaCase?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { AND: [scope, { stage: 'lodged' }, {}] } }),
    );
  });

  it('lists one student’s cases inside the person’s scope', async () => {
    const fake = fakeWithMember();
    await call(routes, fake, actorAs('counsellor'), {
      method: 'GET',
      url: `/visa-cases?studentId=${STUDENT}`,
    });
    expect(fake.tenant.visaCase?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ counsellorMemberId: ME }, {}, {}, { studentId: STUDENT }] },
      }),
    );
  });

  it('refuses a student filter that is not an ID, without echoing it', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/visa-cases?studentId=SYNTHETIC-NOT-AN-ID',
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain('SYNTHETIC-NOT-AN-ID');
    expect(fake.tenant.visaCase?.findMany).not.toHaveBeenCalled();
  });

  it('returns list items with names and nothing else', async () => {
    const fake = fakeWithMember();
    fake.tenant.visaCase?.findMany?.mockResolvedValue([
      {
        id: RECORD,
        studentId: STUDENT,
        applicationId: APPLICATION,
        stage: 'lodged',
        counsellorMemberId: null,
        documentationOfficerMemberId: null,
        furtherInformationDueOn: null,
        stageChangedAt: NOW,
        updatedAt: NOW,
        lodgementReference: 'SYNTHETIC-TRN-LEAK',
      },
    ]);
    fake.tenant.student?.findMany?.mockResolvedValue([
      { id: STUDENT, fullName: SYNTHETIC.studentName },
    ]);
    fake.tenant.application?.findMany?.mockResolvedValue([
      { id: APPLICATION, courseName: 'Synthetic Diploma', intake: '2027-02', providerId: RECORD },
    ]);
    fake.tenant.provider?.findMany?.mockResolvedValue([
      { id: RECORD, name: 'Synthetic Institute' },
    ]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/visa-cases',
    });
    expect(response.json()).toEqual({
      items: [
        {
          id: RECORD,
          student: { id: STUDENT, fullName: SYNTHETIC.studentName },
          application: { id: APPLICATION, courseName: 'Synthetic Diploma', intake: '2027-02' },
          provider: { id: RECORD, name: 'Synthetic Institute' },
          stage: 'lodged',
          counsellor: null,
          documentationOfficer: null,
          furtherInformationDueOn: null,
          stageChangedAt: NOW.toISOString(),
          updatedAt: NOW.toISOString(),
        },
      ],
      nextCursor: null,
    });
  });

  it('shows a reply deadline only while further information is requested', async () => {
    const fake = fakeWithMember();
    const answered = {
      studentId: STUDENT,
      applicationId: APPLICATION,
      counsellorMemberId: null,
      documentationOfficerMemberId: null,
      furtherInformationDueOn: '2026-12-21',
      stageChangedAt: NOW,
      updatedAt: NOW,
    };
    fake.tenant.visaCase?.findMany?.mockResolvedValue([
      { ...answered, id: RECORD, stage: 'further_information_requested' },
      { ...answered, id: STUDENT, stage: 'refused' },
    ]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/visa-cases',
    });
    const body = response.json<{ items: { furtherInformationDueOn: string | null }[] }>();
    expect(body.items.map((item) => item.furtherInformationDueOn)).toEqual(['2026-12-21', null]);
  });
});

describe('GET /visa-cases/stages', () => {
  it('names every stage from the Australia pack, with counts', async () => {
    const fake = fakeWithMember();
    fake.tenant.visaCase?.groupBy?.mockResolvedValue([{ stage: 'lodged', _count: { _all: 2 } }]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/visa-cases/stages',
    });
    const body = response.json<{
      pack: { code: string };
      stages: { code: string; name: string; count: number }[];
    }>();
    expect(body.pack.code).toBe('au');
    expect(body.stages.map((stage) => stage.code)).toEqual([...VISA_STAGES]);
    expect(body.stages.find((stage) => stage.code === 'lodged')).toEqual({
      code: 'lodged',
      name: 'Lodged',
      count: 2,
    });
  });
});

describe('the Australia pack', () => {
  it('lists exactly the visa stages the state machine knows', () => {
    const stages = packs.countries
      .get('au')
      ?.stages.filter((stage) => stage.track === 'visa')
      .map((stage) => stage.code);
    expect(stages).toEqual([...VISA_STAGES]);
  });
});
