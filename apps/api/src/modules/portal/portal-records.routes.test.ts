import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import type { PackLibrary } from '@aos/shared/packs';
import { beforeAll, describe, expect, it } from 'vitest';
import { SYSTEM_ACTOR_ID } from '../../platform/audit/audit';
import type { StudentActor } from '../../platform/context';
import { deriveFieldKey } from '../../platform/field-encryption';
import { buildApp } from '../../platform/http/app';
import { createPortalRoutes } from '../../platform/http/portal-route';
import { createLogger } from '../../platform/logger';
import { loadPackLibrary } from '../../platform/packs/load-packs';
import { createFakeStorage } from '../../test/fake-storage';
import { auditActionsOf, flexibleFakeDatabase } from '../../test/fake-tenant';
import { BRANCH, ME, ORG, RECORD } from '../../test/route-contract';
import { SYNTHETIC } from '../../test/synthetic';
import { REPLY_TASK_TITLE } from './portal-messages.service';
import { studentRecordRoutes } from './portal-records.routes';

const NOW = new Date('2026-12-08T10:00:00.000Z');
const PORTAL_ORIGIN = 'http://localhost:5175';
const ACCOUNT = '111111111111111111111111';
const ITEM = '222222222222222222222222';
const DOCUMENT = '333333333333333333333333';
const AGREEMENT = '444444444444444444444444';
const NEW_ID = '555555555555555555555555';
const FIELD_KEY = deriveFieldKey(randomBytes(32));
const PACKS_DIRECTORY = fileURLToPath(new URL('../../../../../packs', import.meta.url));
const SYNTHETIC_REFUSAL = 'SYNTHETIC-REFUSAL-NOTE-000';

const STUDENT: StudentActor = {
  kind: 'student',
  portalAccountId: ACCOUNT,
  studentId: RECORD,
  orgId: ORG,
};

let packs: PackLibrary;
beforeAll(async () => {
  packs = await loadPackLibrary(PACKS_DIRECTORY);
});

type Fake = ReturnType<typeof flexibleFakeDatabase>;
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH';

async function portalApp(student: StudentActor | null, fake: Fake = flexibleFakeDatabase()) {
  const app = await buildApp({
    env: {
      WEB_ORIGIN: 'http://localhost:5173',
      PORTAL_ORIGIN,
      COOKIE_SECRET: 'x'.repeat(32),
      NODE_ENV: 'test',
    },
    logger: createLogger({ level: 'silent', pretty: false }),
    db: fake.db,
    resolveSession: () => Promise.resolve(null),
    routes: studentRecordRoutes({
      clock: () => NOW,
      routes: createPortalRoutes({
        resolvePortalSession: () => Promise.resolve(student),
        secureCookies: false,
      }),
      storage: createFakeStorage().storage,
      packs,
      fieldKey: FIELD_KEY,
    }),
  });
  return (method: Method, url: string, body?: unknown) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: { origin: PORTAL_ORIGIN },
      ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
    });
}

const EMPTY_PROFILE = {
  sponsors: [],
  education: [],
  work: [],
  tests: [],
  travel: [],
  visaHistory: [],
};
const REFUSED_VISA = {
  country: 'Synthetic Country',
  visaType: 'Student',
  year: 2024,
  outcome: 'refused',
  refusalNote: SYNTHETIC_REFUSAL,
};

const ROUTES: [Method, string, unknown][] = [
  ['GET', '/portal/home', undefined],
  ['GET', '/portal/profile', undefined],
  ['PUT', '/portal/profile', EMPTY_PROFILE],
  ['PATCH', '/portal/profile/language', { preferredLanguage: 'ne' }],
  ['GET', '/portal/documents', undefined],
  ['POST', `/portal/documents/${ITEM}/uploads`, undefined],
  ['POST', `/portal/documents/uploads/${DOCUMENT}/complete`, undefined],
  ['GET', `/portal/documents/uploads/${DOCUMENT}/check`, undefined],
  ['GET', '/portal/sponsor-list', undefined],
  ['GET', '/portal/agreement', undefined],
  [
    'POST',
    `/portal/agreement/${AGREEMENT}/sign`,
    { typedName: SYNTHETIC.studentName, confirmRead: true },
  ],
  ['GET', '/portal/payments', undefined],
  ['GET', '/portal/applications', undefined],
  ['GET', '/portal/messages', undefined],
  ['POST', '/portal/messages', { body: 'Synthetic question' }],
  ['POST', '/portal/complaints', { summary: 'Synthetic complaint' }],
  ['GET', '/portal/privacy', undefined],
  ['GET', '/portal/privacy/export', undefined],
  ['POST', '/portal/privacy/requests', { kind: 'correction', details: 'Synthetic detail' }],
];

describe('every portal record route needs a portal session', () => {
  it.each(ROUTES)('%s %s answers unauthenticated with none', async (method, url, body) => {
    const fake = flexibleFakeDatabase();
    const send = await portalApp(null, fake);
    const response = await send(method, url, body);
    expect(response.statusCode).toBe(401);
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });
});

describe('invalid input is refused without echoing it', () => {
  it.each<[string, Method, string, unknown, string]>([
    [
      'a profile with a student ID',
      'PUT',
      '/portal/profile',
      { ...EMPTY_PROFILE, studentId: 'SYNTHETIC-STUDENT-ID' },
      'SYNTHETIC-STUDENT-ID',
    ],
    [
      'a refusal note on a granted visa',
      'PUT',
      '/portal/profile',
      { ...EMPTY_PROFILE, visaHistory: [{ ...REFUSED_VISA, outcome: 'granted' }] },
      SYNTHETIC_REFUSAL,
    ],
    [
      'a language the portal does not have',
      'PATCH',
      '/portal/profile/language',
      { preferredLanguage: 'SYNTHETIC-LANG' },
      'SYNTHETIC-LANG',
    ],
    [
      'an item ID that is not an ID',
      'POST',
      '/portal/documents/SYNTHETIC-ITEM/uploads',
      undefined,
      'SYNTHETIC-ITEM',
    ],
    [
      'a signature without the read tick',
      'POST',
      `/portal/agreement/${AGREEMENT}/sign`,
      { typedName: SYNTHETIC.studentName, confirmRead: false },
      SYNTHETIC.studentName,
    ],
    [
      'a message over 2000 characters',
      'POST',
      '/portal/messages',
      { body: `SYNTHETIC-MESSAGE${'x'.repeat(2000)}` },
      'SYNTHETIC-MESSAGE',
    ],
    [
      'a complaint naming an organisation',
      'POST',
      '/portal/complaints',
      { summary: 'Synthetic complaint', orgId: 'SYNTHETIC-ORG' },
      'SYNTHETIC-ORG',
    ],
    [
      'a request of an unknown kind',
      'POST',
      '/portal/privacy/requests',
      { kind: 'SYNTHETIC-KIND', details: 'Synthetic detail' },
      'SYNTHETIC-KIND',
    ],
  ])('%s', async (_what, method, url, body, echo) => {
    const fake = flexibleFakeDatabase();
    const send = await portalApp(STUDENT, fake);
    const response = await send(method, url, body);
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain(echo);
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });
});

describe('a record that is not the student’s is not found', () => {
  it.each<[string, Method, string, unknown]>([
    ['upload to an item', 'POST', `/portal/documents/${ITEM}/uploads`, undefined],
    ['complete an upload', 'POST', `/portal/documents/uploads/${DOCUMENT}/complete`, undefined],
    ['read an upload check', 'GET', `/portal/documents/uploads/${DOCUMENT}/check`, undefined],
    [
      'sign an agreement',
      'POST',
      `/portal/agreement/${AGREEMENT}/sign`,
      { typedName: SYNTHETIC.studentName, confirmRead: true },
    ],
  ])('cannot %s', async (_what, method, url, body) => {
    const fake = flexibleFakeDatabase();
    const send = await portalApp(STUDENT, fake);
    const response = await send(method, url, body);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('looks up the item with the session’s student, never one from input', async () => {
    const fake = flexibleFakeDatabase();
    const send = await portalApp(STUDENT, fake);
    await send('POST', `/portal/documents/${ITEM}/uploads`);
    expect(fake.tenant.checklistItem?.findFirst?.mock.calls[0]?.[0]).toMatchObject({
      where: { id: ITEM, studentId: RECORD },
    });
  });

  it('looks up only uploads the student made', async () => {
    const fake = flexibleFakeDatabase();
    const send = await portalApp(STUDENT, fake);
    await send('POST', `/portal/documents/uploads/${DOCUMENT}/complete`);
    expect(fake.tenant.document?.findFirst?.mock.calls[0]?.[0]).toMatchObject({
      where: {
        id: DOCUMENT,
        studentId: RECORD,
        uploaderKind: 'student',
        uploadedByStudentId: RECORD,
      },
    });
  });
});

describe('profile', () => {
  async function savedProfile(): Promise<{ sealed: string; data: Record<string, unknown> }> {
    const fake = flexibleFakeDatabase();
    const send = await portalApp(STUDENT, fake);
    const response = await send('PUT', '/portal/profile', {
      ...EMPTY_PROFILE,
      sponsors: [{ name: 'Synthetic Sponsor', relationship: 'Father', phone: SYNTHETIC.phone }],
      visaHistory: [REFUSED_VISA],
    });
    expect(response.json()).toEqual({ studentId: RECORD });
    const data = (
      fake.tenant.studentProfile?.create?.mock.calls[0]?.[0] as { data: Record<string, unknown> }
    ).data;
    return { sealed: String(data.visaHistorySealed), data };
  }

  it('saves the lists for the session’s student, sealing the visa history, and audits', async () => {
    const fake = flexibleFakeDatabase();
    const send = await portalApp(STUDENT, fake);
    await send('PUT', '/portal/profile', { ...EMPTY_PROFILE, visaHistory: [REFUSED_VISA] });
    const data = (
      fake.tenant.studentProfile?.create?.mock.calls[0]?.[0] as { data: Record<string, unknown> }
    ).data;
    expect(data).toMatchObject({ orgId: ORG, studentId: RECORD, visaHistoryCount: 1 });
    expect(JSON.stringify(data)).not.toContain(SYNTHETIC_REFUSAL);
    expect(fake.tenant.auditEvent?.create?.mock.calls[0]?.[0]).toMatchObject({
      data: { action: 'student_profile.update', actorKind: 'student', actorUserId: ACCOUNT },
    });
  });

  it('stores each sponsor’s number key, so a WhatsApp message from them finds the student', async () => {
    const fake = flexibleFakeDatabase();
    const send = await portalApp(STUDENT, fake);
    await send('PUT', '/portal/profile', {
      ...EMPTY_PROFILE,
      sponsors: [
        { name: 'Synthetic Sponsor', relationship: 'Father', phone: '+000 0000-000123' },
        { name: 'Synthetic Sponsor Two', relationship: 'Uncle', phone: 'none' },
      ],
    });
    const data = (
      fake.tenant.studentProfile?.create?.mock.calls[0]?.[0] as {
        data: { sponsors: { phoneKey: string | null }[] };
      }
    ).data;
    expect(data.sponsors.map((sponsor) => sponsor.phoneKey)).toEqual(['0000000123', null]);
  });

  it('replaces the lists of an existing profile', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.studentProfile?.findFirst?.mockResolvedValue({ id: NEW_ID });
    const send = await portalApp(STUDENT, fake);
    await send('PUT', '/portal/profile', EMPTY_PROFILE);
    expect(fake.tenant.studentProfile?.update?.mock.calls[0]?.[0]).toMatchObject({
      where: { id: NEW_ID },
      data: { sponsors: { set: [] }, visaHistorySealed: null, visaHistoryCount: 0 },
    });
  });

  it('answers conflict when another first save of the same profile won the race', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.studentProfile?.create?.mockRejectedValue(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }),
    );
    const send = await portalApp(STUDENT, fake);
    const response = await send('PUT', '/portal/profile', EMPTY_PROFILE);
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('shows the student their own visa history and contact, masking date of birth and passport', async () => {
    const { sealed, data } = await savedProfile();
    const fake = flexibleFakeDatabase();
    fake.tenant.student?.findUnique?.mockResolvedValue({
      fullName: SYNTHETIC.studentName,
      phone: SYNTHETIC.phone,
      email: SYNTHETIC.email,
      preferredLanguage: 'en',
      dateOfBirthSealed: 'sealed-synthetic',
      passportNumberSealed: null,
    });
    fake.tenant.studentProfile?.findFirst?.mockResolvedValue({
      id: NEW_ID,
      sponsors: data.sponsors,
      education: [],
      work: [],
      tests: [],
      travel: [],
      visaHistorySealed: sealed,
      visaHistoryCount: 1,
      updatedAt: NOW,
    });
    const send = await portalApp(STUDENT, fake);
    const response = await send('GET', '/portal/profile');
    const body = response.json<Record<string, unknown>>();
    expect(body).toMatchObject({
      studentId: RECORD,
      contact: { dateOfBirth: { isSet: true }, passportNumber: { isSet: false } },
      visaHistory: [REFUSED_VISA],
    });
    expect(response.body).not.toContain('sealed-synthetic');
    expect(Object.keys(body).sort()).toEqual(
      [
        'contact',
        'education',
        'sponsors',
        'studentId',
        'tests',
        'travel',
        'updatedAt',
        'visaHistory',
        'work',
      ].sort(),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['student_profile.read_own']);
  });

  it('sets the language on the session’s student and audits', async () => {
    const fake = flexibleFakeDatabase();
    const send = await portalApp(STUDENT, fake);
    await send('PATCH', '/portal/profile/language', { preferredLanguage: 'ne' });
    expect(fake.tenant.student?.updateMany?.mock.calls[0]?.[0]).toEqual({
      where: { id: RECORD },
      data: { preferredLanguage: 'ne' },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['student.language_change']);
  });
});

describe('documents', () => {
  function withItem(fake: Fake, status: string) {
    fake.tenant.checklistItem?.findFirst?.mockResolvedValue({
      id: ITEM,
      status,
      inCurrentChecklist: true,
      currentDocumentId: null,
    });
    fake.tenant.document?.create?.mockResolvedValue({ id: NEW_ID });
    return fake;
  }

  it.each(['missing', 'returned', 'uploaded'])(
    'issues a ticket for an item that is %s, as the student, and audits',
    async (status) => {
      const fake = withItem(flexibleFakeDatabase(), status);
      const send = await portalApp(STUDENT, fake);
      const response = await send('POST', `/portal/documents/${ITEM}/uploads`);
      expect(response.json()).toMatchObject({ documentId: NEW_ID });
      expect(fake.tenant.document?.create?.mock.calls[0]?.[0]).toMatchObject({
        data: {
          studentId: RECORD,
          checklistItemId: ITEM,
          uploaderKind: 'student',
          uploadedByStudentId: RECORD,
          uploadedByMemberId: null,
        },
      });
      expect(auditActionsOf(fake.tenant)).toEqual(['document.upload_start']);
    },
  );

  it.each(['in_review', 'approved', 'not_applicable'])(
    'refuses an upload to an item that is %s',
    async (status) => {
      const fake = withItem(flexibleFakeDatabase(), status);
      const send = await portalApp(STUDENT, fake);
      const response = await send('POST', `/portal/documents/${ITEM}/uploads`);
      expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
      expect(fake.tenant.document?.create).not.toHaveBeenCalled();
    },
  );

  it('refuses to complete an upload whose item was approved meanwhile', async () => {
    const fake = withItem(flexibleFakeDatabase(), 'approved');
    fake.tenant.document?.findFirst?.mockResolvedValue({ id: DOCUMENT, checklistItemId: ITEM });
    const send = await portalApp(STUDENT, fake);
    const response = await send('POST', `/portal/documents/uploads/${DOCUMENT}/complete`);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('lists the checklist with why and the return reason only while returned', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.documentChecklist?.findFirst?.mockResolvedValue({
      requirements: [{ documentType: 'np.passport', reasons: [{ reasonEn: 'Synthetic why' }] }],
    });
    fake.tenant.checklistItem?.findMany?.mockResolvedValue([
      {
        id: ITEM,
        documentType: 'np.passport',
        nameEn: 'Passport',
        status: 'returned',
        statusReason: 'Synthetic return reason',
        inCurrentChecklist: true,
      },
      {
        id: DOCUMENT,
        documentType: 'np.citizenship',
        nameEn: 'Citizenship',
        status: 'not_applicable',
        statusReason: 'SYNTHETIC-STAFF-REASON',
        inCurrentChecklist: true,
      },
    ]);
    const send = await portalApp(STUDENT, fake);
    const response = await send('GET', '/portal/documents');
    expect(response.json()).toEqual({
      items: [
        {
          id: ITEM,
          name: 'Passport',
          why: ['Synthetic why'],
          status: 'returned',
          returnReason: 'Synthetic return reason',
          uploadAllowed: true,
        },
        {
          id: DOCUMENT,
          name: 'Citizenship',
          why: [],
          status: 'not_applicable',
          returnReason: null,
          uploadAllowed: false,
        },
      ],
    });
  });

  it('groups the sponsor list by the pack’s issuer, bank and ward office', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.documentChecklist?.findFirst?.mockResolvedValue({ corridorCode: 'np-au' });
    fake.tenant.checklistItem?.findMany?.mockResolvedValue([
      { id: ITEM, documentType: 'np.bank_statement', nameEn: 'Bank statement' },
      { id: DOCUMENT, documentType: 'np.passport', nameEn: 'Passport' },
      { id: NEW_ID, documentType: 'np.dob_verification', nameEn: 'Date of birth verification' },
    ]);
    const send = await portalApp(STUDENT, fake);
    const body = (await send('GET', '/portal/sponsor-list')).json<{
      groups: { issuer: string; items: { id: string }[] }[];
    }>();
    expect(body.groups.map((group) => [group.issuer, group.items.map((item) => item.id)])).toEqual([
      ['bank', [ITEM]],
      ['ward_office', [NEW_ID]],
    ]);
  });

  it('sends each sponsor list item without the pack’s staff notes', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.documentChecklist?.findFirst?.mockResolvedValue({ corridorCode: 'np-au' });
    fake.tenant.checklistItem?.findMany?.mockResolvedValue([
      { id: ITEM, documentType: 'np.bank_statement', nameEn: 'Bank statement' },
    ]);
    const send = await portalApp(STUDENT, fake);
    const body = (await send('GET', '/portal/sponsor-list')).json<{
      groups: { items: Record<string, unknown>[] }[];
    }>();
    expect(body.groups[0]?.items[0]).toEqual({
      id: ITEM,
      name: 'Bank statement',
      issuedBy: expect.any(String) as unknown,
    });
  });
});

describe('agreement', () => {
  function withAgreement(fake: Fake, status: string) {
    fake.tenant.serviceAgreement?.findFirst?.mockResolvedValue({ id: AGREEMENT, status });
    return fake;
  }
  const sign = { typedName: SYNTHETIC.studentName, confirmRead: true };

  it('signs a sent agreement as the student, by portal acceptance, and audits', async () => {
    const fake = withAgreement(flexibleFakeDatabase(), 'sent');
    const send = await portalApp(STUDENT, fake);
    const response = await send('POST', `/portal/agreement/${AGREEMENT}/sign`, sign);
    expect(response.json()).toEqual({
      studentId: RECORD,
      agreementId: AGREEMENT,
      signedAt: NOW.toISOString(),
    });
    expect(fake.tenant.serviceAgreement?.updateMany?.mock.calls[0]?.[0]).toEqual({
      where: { id: AGREEMENT, studentId: RECORD, status: 'sent' },
      data: {
        status: 'signed',
        signedAt: NOW,
        signatureMethod: 'portal_acceptance',
        signedRecordedByKind: 'student',
        signedRecordedByMemberId: null,
        signedByPortalAccountId: ACCOUNT,
        signedTypedName: SYNTHETIC.studentName,
      },
    });
    expect(fake.tenant.auditEvent?.create?.mock.calls[0]?.[0]).toMatchObject({
      data: { action: 'agreement.sign', actorKind: 'student', resourceId: AGREEMENT },
    });
  });

  it.each(['signed', 'void'])('refuses to sign an agreement that is %s', async (status) => {
    const fake = withAgreement(flexibleFakeDatabase(), status);
    const send = await portalApp(STUDENT, fake);
    const response = await send('POST', `/portal/agreement/${AGREEMENT}/sign`, sign);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('treats a draft as not there: it has not been handed to the student', async () => {
    const fake = withAgreement(flexibleFakeDatabase(), 'draft');
    const send = await portalApp(STUDENT, fake);
    const response = await send('POST', `/portal/agreement/${AGREEMENT}/sign`, sign);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('answers conflict when someone else changed it meanwhile', async () => {
    const fake = withAgreement(flexibleFakeDatabase(), 'sent');
    fake.tenant.serviceAgreement?.updateMany?.mockResolvedValue({ count: 0 });
    const send = await portalApp(STUDENT, fake);
    const response = await send('POST', `/portal/agreement/${AGREEMENT}/sign`, sign);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });
});

describe('payments and applications', () => {
  it('sends invoice lines and receipts without override reasons or colleagues', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.invoice?.findMany?.mockResolvedValue([
      {
        id: ITEM,
        number: 'INV-000001',
        issuedAt: NOW,
        lines: [{ name: 'Counselling', amountMinor: 1000, vatMinor: 130 }],
        subtotalMinor: 1000,
        vatMinor: 130,
        totalMinor: 1130,
        receivedMinor: 500,
        paymentStatus: 'part_paid',
        overrideReason: 'SYNTHETIC-OVERRIDE',
        issuedByMemberId: ME,
      },
    ]);
    fake.tenant.organisationProfile?.findFirst?.mockResolvedValue({
      paymentInstructions: 'Synthetic instructions',
    });
    const send = await portalApp(STUDENT, fake);
    const response = await send('GET', '/portal/payments');
    expect(response.json()).toMatchObject({
      invoices: [{ number: 'INV-000001', outstandingMinor: 630 }],
      paymentInstructions: 'Synthetic instructions',
    });
    expect(response.body).not.toContain('SYNTHETIC-OVERRIDE');
    expect(response.body).not.toContain(ME);
    expect(fake.tenant.invoice?.findMany?.mock.calls[0]?.[0]).toMatchObject({
      where: { studentId: RECORD },
    });
  });

  it('sends each application with its visa stage and no internal fields', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.application?.findMany?.mockResolvedValue([
      {
        id: ITEM,
        providerId: DOCUMENT,
        courseName: 'Synthetic Course',
        intake: '2027-02',
        stage: 'submitted',
        externalReference: 'SYNTHETIC-REFERENCE',
      },
    ]);
    fake.tenant.provider?.findMany?.mockResolvedValue([{ id: DOCUMENT, name: 'Synthetic Uni' }]);
    fake.tenant.visaCase?.findMany?.mockResolvedValue([{ applicationId: ITEM, stage: 'lodged' }]);
    const send = await portalApp(STUDENT, fake);
    const response = await send('GET', '/portal/applications');
    expect(response.json()).toEqual({
      items: [
        {
          id: ITEM,
          providerName: 'Synthetic Uni',
          courseName: 'Synthetic Course',
          intake: '2027-02',
          stage: 'submitted',
          visaStage: 'lodged',
        },
      ],
    });
  });
});

describe('help', () => {
  function withStudent(fake: Fake, counsellorMemberId: string | null = ME) {
    fake.tenant.student?.findUnique?.mockResolvedValue({
      id: RECORD,
      branchId: BRANCH,
      counsellorMemberId,
    });
    fake.tenant.portalMessage?.create?.mockResolvedValue({ id: NEW_ID });
    fake.tenant.membership?.findUnique?.mockResolvedValue({ id: ME, status: 'active' });
    return fake;
  }

  it('sends a message and gives the counsellor a reply task without the message text', async () => {
    const fake = withStudent(flexibleFakeDatabase());
    const send = await portalApp(STUDENT, fake);
    const response = await send('POST', '/portal/messages', { body: 'SYNTHETIC-QUESTION' });
    expect(response.json()).toEqual({ studentId: RECORD, messageId: NEW_ID });
    expect(fake.tenant.task?.create?.mock.calls[0]?.[0]).toMatchObject({
      data: {
        title: REPLY_TASK_TITLE,
        assigneeMemberId: ME,
        createdByMemberId: SYSTEM_ACTOR_ID,
        studentId: RECORD,
        branchId: BRANCH,
      },
    });
    expect(JSON.stringify(fake.tenant.task?.create?.mock.calls)).not.toContain(
      'SYNTHETIC-QUESTION',
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['portal_message.send']);
  });

  it('keeps one open reply task rather than adding another', async () => {
    const fake = withStudent(flexibleFakeDatabase());
    fake.tenant.task?.findFirst?.mockResolvedValue({ id: ITEM });
    const send = await portalApp(STUDENT, fake);
    await send('POST', '/portal/messages', { body: 'Synthetic question' });
    expect(fake.tenant.task?.create).not.toHaveBeenCalled();
  });

  it('makes no task for a student with no counsellor', async () => {
    const fake = withStudent(flexibleFakeDatabase(), null);
    const send = await portalApp(STUDENT, fake);
    await send('POST', '/portal/messages', { body: 'Synthetic question' });
    expect(fake.tenant.task?.create).not.toHaveBeenCalled();
  });

  it('lists messages newest first and marks the consultancy’s on the page as read', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.portalMessage?.findMany?.mockResolvedValue([
      {
        id: NEW_ID,
        direction: 'from_staff',
        body: 'Synthetic reply',
        authorMemberId: ME,
        createdAt: NOW,
        readAt: null,
      },
      {
        id: ITEM,
        direction: 'from_student',
        body: 'Synthetic question',
        authorMemberId: null,
        createdAt: NOW,
        readAt: null,
      },
    ]);
    fake.tenant.membership?.findMany?.mockResolvedValue([{ id: ME, displayName: 'Synthetic' }]);
    const send = await portalApp(STUDENT, fake);
    const response = await send('GET', '/portal/messages');
    expect(response.json<{ items: { id: string }[] }>().items.map((item) => item.id)).toEqual([
      NEW_ID,
      ITEM,
    ]);
    expect(fake.tenant.portalMessage?.updateMany?.mock.calls[0]?.[0]).toMatchObject({
      where: { id: { in: [NEW_ID] }, studentId: RECORD, direction: 'from_staff' },
      data: { readAt: NOW },
    });
  });

  it('records a complaint as a portal grievance at the student’s office, and audits', async () => {
    const fake = withStudent(flexibleFakeDatabase());
    fake.tenant.grievance?.create?.mockResolvedValue({ id: NEW_ID });
    const send = await portalApp(STUDENT, fake);
    const response = await send('POST', '/portal/complaints', { summary: 'Synthetic complaint' });
    expect(response.json()).toEqual({ grievanceId: NEW_ID });
    expect(fake.tenant.grievance?.create?.mock.calls[0]?.[0]).toMatchObject({
      data: {
        orgId: ORG,
        branchId: BRANCH,
        receivedOn: '2026-12-08',
        channel: 'portal',
        studentId: RECORD,
        status: 'open',
        recordedByMemberId: null,
        recordedByPortalAccountId: ACCOUNT,
      },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['grievance.create']);
  });
});

describe('privacy', () => {
  it('records a request for the session’s student and audits', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.dataRequest?.create?.mockResolvedValue({ id: NEW_ID });
    const send = await portalApp(STUDENT, fake);
    const response = await send('POST', '/portal/privacy/requests', {
      kind: 'deletion',
      details: 'Synthetic detail',
    });
    expect(response.json()).toEqual({ studentId: RECORD, dataRequestId: NEW_ID });
    expect(fake.tenant.dataRequest?.create?.mock.calls[0]?.[0]).toMatchObject({
      data: { studentId: RECORD, kind: 'deletion', status: 'open', portalAccountId: ACCOUNT },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['data_request.create']);
  });

  it('refuses a sixth open request', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.dataRequest?.count?.mockResolvedValue(5);
    const send = await portalApp(STUDENT, fake);
    const response = await send('POST', '/portal/privacy/requests', {
      kind: 'correction',
      details: 'Synthetic detail',
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('exports the student’s own data and audits it as privacy.export', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.student?.findUnique?.mockResolvedValue({
      fullName: SYNTHETIC.studentName,
      phone: SYNTHETIC.phone,
      email: null,
      preferredLanguage: 'en',
      dateOfBirthSealed: null,
      passportNumberSealed: 'SYNTHETIC-SEALED-PASSPORT',
    });
    const send = await portalApp(STUDENT, fake);
    const response = await send('GET', '/portal/privacy/export');
    expect(response.json()).toMatchObject({
      studentId: RECORD,
      exportedAt: NOW.toISOString(),
      contact: { fullName: SYNTHETIC.studentName, passportNumber: { isSet: true } },
      profile: null,
      truncated: false,
    });
    expect(response.body).not.toContain('SYNTHETIC-SEALED-PASSPORT');
    expect(fake.tenant.auditEvent?.create?.mock.calls[0]?.[0]).toMatchObject({
      data: { action: 'privacy.export', actorKind: 'student', resourceId: RECORD },
    });
  });

  it('counts what is held for the session’s student only', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.invoice?.count?.mockResolvedValue(2);
    const send = await portalApp(STUDENT, fake);
    const response = await send('GET', '/portal/privacy');
    expect(response.json()).toMatchObject({ held: { contact: true, invoices: 2 } });
    expect(fake.tenant.invoice?.count?.mock.calls[0]?.[0]).toEqual({
      where: { studentId: RECORD },
    });
  });

  it('counts the student’s own WhatsApp conversations and messages', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.conversation?.findMany?.mockResolvedValue([
      { id: 'c00000000000000000000001' },
      { id: 'c00000000000000000000002' },
    ]);
    fake.tenant.message?.count?.mockResolvedValue(9);
    const send = await portalApp(STUDENT, fake);
    const response = await send('GET', '/portal/privacy');
    expect(response.json()).toMatchObject({
      held: { whatsappConversations: 2, whatsappMessages: 9 },
    });
    expect(fake.tenant.conversation?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { studentId: RECORD } }),
    );
    expect(fake.tenant.message?.count).toHaveBeenCalledWith({
      where: {
        conversationId: { in: ['c00000000000000000000001', 'c00000000000000000000002'] },
      },
    });
  });

  it('puts the student’s WhatsApp messages in the download: direction, time, type and text only', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.student?.findUnique?.mockResolvedValue({
      fullName: SYNTHETIC.studentName,
      phone: SYNTHETIC.phone,
      email: null,
      preferredLanguage: 'en',
      dateOfBirthSealed: null,
      passportNumberSealed: null,
    });
    fake.tenant.conversation?.findMany?.mockResolvedValue([{ id: 'c00000000000000000000001' }]);
    fake.tenant.message?.findMany?.mockResolvedValue([
      {
        direction: 'inbound',
        sentAt: NOW,
        type: 'text',
        text: 'Synthetic question',
        metaMessageId: 'wamid.must-not-leave',
      },
      { direction: 'inbound', sentAt: NOW, type: 'audio', text: null },
    ]);
    const send = await portalApp(STUDENT, fake);
    const response = await send('GET', '/portal/privacy/export');
    expect(response.json<{ whatsappMessages: unknown }>().whatsappMessages).toEqual([
      { direction: 'inbound', sentAt: NOW.toISOString(), type: 'text', text: 'Synthetic question' },
      { direction: 'inbound', sentAt: NOW.toISOString(), type: 'audio', text: null },
    ]);
    expect(response.body).not.toContain('must-not-leave');
  });

  it('lists decided requests with the decision and the note, and open ones apart', async () => {
    const fake = flexibleFakeDatabase();
    const decided = {
      id: ITEM,
      studentId: RECORD,
      kind: 'deletion',
      details: 'Synthetic details',
      status: 'declined',
      decisionNote: 'Synthetic note from the consultancy',
      decidedByMemberId: ME,
      decidedAt: NOW,
      createdAt: NOW,
    };
    fake.tenant.dataRequest?.findMany?.mockImplementation((args: { where: { status: unknown } }) =>
      Promise.resolve(args.where.status === 'open' ? [] : [decided]),
    );
    const send = await portalApp(STUDENT, fake);
    const response = await send('GET', '/portal/privacy');
    const body = response.json<{ openRequests: unknown[]; decidedRequests: unknown[] }>();
    expect(body.openRequests).toEqual([]);
    expect(body.decidedRequests).toEqual([
      {
        id: ITEM,
        kind: 'deletion',
        status: 'declined',
        decisionNote: 'Synthetic note from the consultancy',
        decidedAt: NOW.toISOString(),
      },
    ]);
    const decidedQuery = fake.tenant.dataRequest?.findMany?.mock.calls[1]?.[0] as {
      where: unknown;
    };
    expect(decidedQuery.where).toEqual({
      studentId: RECORD,
      status: { in: ['done', 'declined'] },
    });
    expect(response.body).not.toContain(ME);
  });
});

describe('home', () => {
  it('lists the next steps from the records, with counts', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.student?.findUnique?.mockResolvedValue({
      stage: 'documents',
      counsellorMemberId: ME,
    });
    fake.tenant.serviceAgreement?.count?.mockResolvedValue(1);
    fake.tenant.checklistItem?.count?.mockImplementation((args: { where: { status: string } }) =>
      Promise.resolve(args.where.status === 'missing' ? 3 : 1),
    );
    fake.tenant.invoice?.findMany?.mockResolvedValue([{ totalMinor: 100, receivedMinor: 0 }]);
    fake.tenant.portalMessage?.count?.mockResolvedValue(2);
    fake.tenant.membership?.findMany?.mockResolvedValue([{ id: ME, displayName: 'Synthetic' }]);
    const send = await portalApp(STUDENT, fake);
    const response = await send('GET', '/portal/home');
    expect(response.json()).toEqual({
      stage: { current: 'documents', step: 2, of: 8 },
      counsellorName: 'Synthetic',
      nextSteps: [
        { kind: 'give_consent', count: 1 },
        { kind: 'sign_agreement', count: 1 },
        { kind: 'upload_documents', count: 3 },
        { kind: 'replace_returned_documents', count: 1 },
        { kind: 'pay_invoices', count: 1 },
        { kind: 'read_messages', count: 2 },
      ],
      latestMessages: [],
    });
  });
});
