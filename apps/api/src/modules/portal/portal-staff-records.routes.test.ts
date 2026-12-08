import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { StudentActor } from '../../platform/context';
import { deriveFieldKey } from '../../platform/field-encryption';
import { auditActionsOf, flexibleFakeDatabase } from '../../test/fake-tenant';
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
import { saveOwnProfile } from './portal-profile.service';
import { staffRecordRoutes } from './portal-records.routes';

const NOW = new Date('2026-12-08T10:00:00.000Z');
const FIELD_KEY = deriveFieldKey(randomBytes(32));
const REQUEST = '666666666666666666666666';
const MESSAGE = '777777777777777777777777';
const SYNTHETIC_REFUSAL = 'SYNTHETIC-REFUSAL-NOTE-000';
const routes = staffRecordRoutes({ clock: () => NOW, fieldKey: FIELD_KEY });

const decision = { status: 'declined', note: 'Synthetic decision note' };

describeRouteContracts(routes, [
  {
    name: 'GET /students/:studentId/profile',
    method: 'GET',
    url: `/students/${RECORD}/profile`,
    action: 'student.read',
    invalid: { url: '/students/SYNTHETIC-ID/profile', echo: 'SYNTHETIC-ID' },
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/profile/reveal-visa-history',
    method: 'POST',
    url: `/students/${RECORD}/profile/reveal-visa-history`,
    action: 'student.reveal_sensitive',
    invalid: { url: '/students/SYNTHETIC-ID/profile/reveal-visa-history', echo: 'SYNTHETIC-ID' },
    readsRecord: true,
  },
  {
    name: 'GET /students/:studentId/messages',
    method: 'GET',
    url: `/students/${RECORD}/messages`,
    action: 'portal.message',
    invalid: { url: '/students/SYNTHETIC-ID/messages', echo: 'SYNTHETIC-ID' },
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/messages',
    method: 'POST',
    url: `/students/${RECORD}/messages`,
    action: 'portal.message',
    body: { body: 'Synthetic reply' },
    invalid: { body: { body: 'SYNTHETIC-REPLY', studentId: RECORD }, echo: 'SYNTHETIC-REPLY' },
    readsRecord: true,
  },
  {
    name: 'GET /data-requests',
    method: 'GET',
    url: '/data-requests',
    action: 'data_request.manage',
    invalid: { url: '/data-requests?status=SYNTHETIC-STATUS', echo: 'SYNTHETIC-STATUS' },
  },
  {
    name: 'GET /students/:studentId/data-requests',
    method: 'GET',
    url: `/students/${RECORD}/data-requests`,
    action: 'data_request.manage',
    invalid: { url: '/students/SYNTHETIC-ID/data-requests', echo: 'SYNTHETIC-ID' },
    readsRecord: true,
  },
  {
    name: 'POST /data-requests/:dataRequestId/decide',
    method: 'POST',
    url: `/data-requests/${REQUEST}/decide`,
    action: 'data_request.manage',
    body: decision,
    invalid: { body: { status: 'open', note: 'SYNTHETIC-NOTE' }, echo: 'SYNTHETIC-NOTE' },
    readsRecord: true,
  },
]);

function withStudent(fake: Fake): Fake {
  fake.tenant.student?.findFirst?.mockResolvedValue({
    id: RECORD,
    branchId: BRANCH,
    stage: 'documents',
    leadId: null,
  });
  return fake;
}

async function sealedProfileRow() {
  const writer = flexibleFakeDatabase();
  const student: StudentActor = {
    kind: 'student',
    portalAccountId: MESSAGE,
    studentId: RECORD,
    orgId: ORG,
  };
  await saveOwnProfile(writer.tenant as never, FIELD_KEY, student, {
    sponsors: [],
    education: [],
    work: [],
    tests: [],
    travel: [],
    visaHistory: [
      {
        country: 'Synthetic Country',
        visaType: 'Student',
        year: 2024,
        outcome: 'refused',
        refusalNote: SYNTHETIC_REFUSAL,
      },
    ],
  });
  const data = (
    writer.tenant.studentProfile?.create?.mock.calls[0]?.[0] as {
      data: { visaHistorySealed: string };
    }
  ).data;
  return {
    id: REQUEST,
    sponsors: [],
    education: [],
    work: [],
    tests: [],
    travel: [],
    visaHistorySealed: data.visaHistorySealed,
    visaHistoryCount: 1,
    updatedAt: NOW,
  };
}

describe('profile on the student record', () => {
  it('masks the visa history: whether it is set and how many entries', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.studentProfile?.findFirst?.mockResolvedValue(await sealedProfileRow());
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'GET',
      url: `/students/${RECORD}/profile`,
    });
    expect(response.json()).toMatchObject({
      studentId: RECORD,
      visaHistory: { isSet: true, count: 1 },
    });
    expect(response.body).not.toContain(SYNTHETIC_REFUSAL);
    expect(JSON.stringify(fake.tenant.student?.findFirst?.mock.calls[0]?.[0])).toContain(
      `"counsellorMemberId":"${ME}"`,
    );
  });

  it('reveals the visa history in clear and audits the reveal', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.studentProfile?.findFirst?.mockResolvedValue(await sealedProfileRow());
    const response = await call(routes, fake, actorAs('documentation_officer'), {
      method: 'POST',
      url: `/students/${RECORD}/profile/reveal-visa-history`,
    });
    expect(response.json()).toMatchObject({
      visaHistory: [{ outcome: 'refused', refusalNote: SYNTHETIC_REFUSAL }],
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['student_profile.reveal_visa_history']);
  });
});

describe('messages on the student record', () => {
  it('replies as the colleague and audits', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.portalMessage?.create?.mockResolvedValue({ id: MESSAGE });
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `/students/${RECORD}/messages`,
      body: { body: 'Synthetic reply' },
    });
    expect(response.json()).toEqual({ studentId: RECORD, messageId: MESSAGE });
    expect(fake.tenant.portalMessage?.create?.mock.calls[0]?.[0]).toMatchObject({
      data: { orgId: ORG, studentId: RECORD, direction: 'from_staff', authorMemberId: ME },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['portal_message.reply']);
  });

  it('marks the student’s messages on the page as read, and sends only the listed fields', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.portalMessage?.findMany?.mockResolvedValue([
      {
        id: MESSAGE,
        direction: 'from_student',
        body: 'Synthetic question',
        authorMemberId: null,
        createdAt: NOW,
        readAt: null,
        portalAccountId: 'SYNTHETIC-ACCOUNT',
      },
    ]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: `/students/${RECORD}/messages`,
    });
    expect(response.body).not.toContain('SYNTHETIC-ACCOUNT');
    expect(fake.tenant.portalMessage?.updateMany?.mock.calls[0]?.[0]).toMatchObject({
      where: { id: { in: [MESSAGE] }, direction: 'from_student' },
      data: { readAt: NOW },
    });
  });
});

describe('data requests', () => {
  it('records the owner’s decision and audits', async () => {
    const fake = fakeWithMember();
    fake.tenant.dataRequest?.findUnique?.mockResolvedValue({
      id: REQUEST,
      studentId: RECORD,
      status: 'open',
      kind: 'correction',
    });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/data-requests/${REQUEST}/decide`,
      body: decision,
    });
    expect(response.json()).toEqual({ studentId: RECORD, dataRequestId: REQUEST, whatsApp: null });
    expect(fake.tenant.dataRequest?.updateMany?.mock.calls[0]?.[0]).toEqual({
      where: { id: REQUEST, status: 'open' },
      data: {
        status: 'declined',
        decisionNote: 'Synthetic decision note',
        decidedByMemberId: ME,
        decidedAt: NOW,
      },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['data_request.decide']);
  });

  it('lists the student’s WhatsApp records with a deletion decision, deleting none', async () => {
    const fake = fakeWithMember();
    fake.tenant.dataRequest?.findUnique?.mockResolvedValue({
      id: REQUEST,
      studentId: RECORD,
      status: 'open',
      kind: 'deletion',
    });
    fake.tenant.conversation?.findMany?.mockResolvedValue([{ id: 'c00000000000000000000001' }]);
    fake.tenant.message?.count?.mockResolvedValue(12);
    fake.tenant.conversationNote?.count?.mockResolvedValue(2);
    fake.tenant.inboxSuggestion?.count?.mockResolvedValue(3);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/data-requests/${REQUEST}/decide`,
      body: decision,
    });
    expect(response.json()).toMatchObject({
      whatsApp: { conversations: 1, messages: 12, notes: 2, suggestions: 3 },
    });
    expect(fake.tenant.conversation?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { studentId: RECORD } }),
    );
    expect(fake.tenant.message?.deleteMany).not.toHaveBeenCalled();
    expect(fake.tenant.conversation?.deleteMany).not.toHaveBeenCalled();
  });

  it.each(['done', 'declined'])('refuses to decide a request already %s', async (status) => {
    const fake = fakeWithMember();
    fake.tenant.dataRequest?.findUnique?.mockResolvedValue({
      id: REQUEST,
      studentId: RECORD,
      status,
    });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/data-requests/${REQUEST}/decide`,
      body: { ...decision, status: 'done' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('refuses a note with a verdict on the student, without echoing it', async () => {
    const fake = fakeWithMember();
    fake.tenant.dataRequest?.findUnique?.mockResolvedValue({
      id: REQUEST,
      studentId: RECORD,
      status: 'open',
    });
    const note = 'Declined because your synthetic document is fake';
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/data-requests/${REQUEST}/decide`,
      body: { ...decision, note },
    });
    expect(response.json()).toMatchObject({
      error: { code: 'invalid_input', issues: [{ path: 'body.note' }] },
    });
    expect(response.body).not.toContain(note);
    expect(fake.tenant.dataRequest?.updateMany).not.toHaveBeenCalled();
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('answers conflict when another decision landed meanwhile', async () => {
    const fake = fakeWithMember();
    fake.tenant.dataRequest?.findUnique?.mockResolvedValue({
      id: REQUEST,
      studentId: RECORD,
      status: 'open',
    });
    fake.tenant.dataRequest?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/data-requests/${REQUEST}/decide`,
      body: decision,
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('filters the owner’s list by status', async () => {
    const fake = fakeWithMember();
    await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/data-requests?status=open',
    });
    expect(fake.tenant.dataRequest?.findMany?.mock.calls[0]?.[0]).toMatchObject({
      where: { status: 'open' },
      orderBy: { id: 'desc' },
      take: 26,
    });
  });
});
