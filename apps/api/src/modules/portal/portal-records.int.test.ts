import { randomBytes } from 'node:crypto';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { SYSTEM_ACTOR_ID } from '../../platform/audit/audit';
import { runWithContext, type Actor } from '../../platform/context';
import { createDatabase, type Database } from '../../platform/db/database';
import { PORTAL_COOKIE_NAME } from '../../platform/portal-auth/portal-session';
import { buildAuthApp, FROM_PORTAL, FROM_WEB_APP, TestClock } from '../../test/auth-harness';
import { createCapturingCodeSender } from '../../test/fake-code-sender';
import { SYNTHETIC } from '../../test/synthetic';
import {
  createTestOrganisation,
  syntheticPhone,
  type TestMember,
  type TestOrganisation,
} from '../../test/tenant-harness';
import { sessionOf } from '../../test/session-actor';
import { CONSENT_NOTICE } from '../consent';
import { REPLY_TASK_TITLE } from './portal-messages.service';

/**
 * The student portal's record routes against the real database, through the
 * real routes: two organisations, and two students in organisation A. One
 * student cannot read or change another student's records through any
 * portal route, and organisation A's staff cannot reach B's.
 */

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH';

let db: Database;
let app: FastifyInstance;
const clock = new TestClock();
const codes = createCapturingCodeSender();
let staff: Actor | null = null;
let orgA: TestOrganisation;
let orgB: TestOrganisation;

/** Every fact the packs ask about, so no rule is left undecided. Synthetic. */
const ALL_FACTS = {
  'funding.route': 'savings',
  'sponsors.count': 1,
  'sponsors.income_sources': ['salary'],
  marital_status: 'single',
  'dependants.count': 0,
  'age.years': 20,
  'study_gap.months': 0,
  'employment.has_history': false,
  'visa_history.prior_refusal': false,
  'provider.type': 'university',
  'education.bachelor_completed': false,
  'education.foreign_qualification': false,
  'offer.received': true,
};

const AGREEMENT_DETAILS = {
  services: 'Course counselling and application lodging (synthetic)',
  fees: 'Counselling fee per the published schedule (synthetic)',
  institutions: 'Synthetic University',
};

const SYNTHETIC_REFUSAL = 'SYNTHETIC-REFUSAL-NOTE-000';
const EMPTY_PROFILE = {
  sponsors: [],
  education: [],
  work: [],
  tests: [],
  travel: [],
  visaHistory: [],
};

function syntheticAddress(): string {
  const [a = 0, b = 0, c = 0] = randomBytes(3);
  return `10.${String(a)}.${String(b)}.${String(c)}`;
}

function uniqueEmail(): string {
  return `nobody+${randomBytes(4).toString('hex')}@synthetic.invalid`;
}

function asStaff(member: TestMember, method: Method, url: string, body?: unknown) {
  staff = member.actor;
  return app.inject({
    method,
    url: `/api${url}`,
    headers: FROM_WEB_APP,
    ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
  });
}

async function staffOk<T>(member: TestMember, method: Method, url: string, body?: unknown) {
  const response = await asStaff(member, method, url, body);
  if (response.statusCode !== 200) {
    throw new Error(`${method} ${url}: ${String(response.statusCode)} ${response.body}`);
  }
  return response.json<T>();
}

function asPortal(cookie: string, method: Method, url: string, body?: unknown) {
  staff = null;
  return app.inject({
    method,
    url: `/api${url}`,
    headers: { ...FROM_PORTAL, cookie },
    remoteAddress: syntheticAddress(),
    ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
  });
}

function portalCookieFrom(response: LightMyRequestResponse): string {
  const cookie = response.cookies.find((candidate) => candidate.name === PORTAL_COOKIE_NAME);
  if (!cookie?.value) throw new Error(`No portal cookie: ${String(response.statusCode)}`);
  return `${PORTAL_COOKIE_NAME}=${cookie.value}`;
}

interface PortalStudent {
  studentId: string;
  cookie: string;
}

/** A student with a checklist and a sent agreement, signed in to the portal. */
async function portalStudent(org: TestOrganisation): Promise<PortalStudent> {
  const { studentId } = await staffOk<{ studentId: string }>(org.owner, 'POST', '/students', {
    fullName: SYNTHETIC.studentName,
    phone: syntheticPhone(),
    email: uniqueEmail(),
    branchId: org.branchId,
    destinationCountry: 'AU',
    counsellorMemberId: org.counsellor.memberId,
  });
  await staffOk(org.owner, 'POST', `/students/${studentId}/checklist`, { facts: ALL_FACTS });
  const templates = await staffOk<{ items: { id: string }[] }>(
    org.owner,
    'GET',
    '/templates?kind=agreement',
  );
  const { agreementId } = await staffOk<{ agreementId: string }>(
    org.owner,
    'POST',
    `/students/${studentId}/agreements`,
    { templateId: templates.items[0]?.id, ...AGREEMENT_DETAILS },
  );
  await staffOk(org.owner, 'POST', `/students/${studentId}/agreements/${agreementId}/sent`, {
    channel: 'in_person',
  });

  const invite = await staffOk<{ inviteUrl: string; accountId: string }>(
    org.counsellor,
    'POST',
    `/students/${studentId}/portal-invite`,
  );
  const token = invite.inviteUrl.slice(invite.inviteUrl.indexOf('#token=') + '#token='.length);
  staff = null;
  await app.inject({
    method: 'POST',
    url: '/api/portal/auth/invite/start',
    headers: FROM_PORTAL,
    remoteAddress: syntheticAddress(),
    payload: { token },
  });
  const verified = await app.inject({
    method: 'POST',
    url: '/api/portal/auth/invite/verify',
    headers: FROM_PORTAL,
    remoteAddress: syntheticAddress(),
    payload: { token, code: codes.lastCodeFor(invite.accountId) },
  });
  return { studentId, cookie: portalCookieFrom(verified) };
}

async function setUpOrganisation(org: TestOrganisation): Promise<void> {
  await staffOk(org.owner, 'PUT', '/organisation', {
    legalName: 'Synthetic Consultancy Pvt Ltd',
    licenceNumber: 'SYNTHETIC-LICENCE-000',
    paymentInstructions: 'Pay into Synthetic Bank account 000 and quote the invoice number',
  });
  await staffOk(org.owner, 'PATCH', `/branches/${org.branchId}`, {
    address: 'Synthetic Street 0, Synthetic City',
  });
  await staffOk(org.owner, 'POST', '/templates/defaults');
}

async function portalOk<T>(student: PortalStudent, method: Method, url: string, body?: unknown) {
  const response = await asPortal(student.cookie, method, url, body);
  if (response.statusCode !== 200) {
    throw new Error(`${method} ${url}: ${String(response.statusCode)} ${response.body}`);
  }
  return response.json<T>();
}

async function firstItem(student: PortalStudent) {
  const checklist = await portalOk<{ items: { id: string; uploadAllowed: boolean }[] }>(
    student,
    'GET',
    '/portal/documents',
  );
  const item = checklist.items.find((candidate) => candidate.uploadAllowed);
  if (!item) throw new Error('no item takes an upload');
  return { item, ids: checklist.items.map((candidate) => candidate.id) };
}

async function agreementOf(student: PortalStudent) {
  const read = await portalOk<{ agreement: { id: string; status: string } | null }>(
    student,
    'GET',
    '/portal/agreement',
  );
  if (!read.agreement) throw new Error('no agreement');
  return read.agreement;
}

async function auditActions(org: TestOrganisation, resourceId: string): Promise<string[]> {
  const events = await runWithContext({ requestId: 'test', actor: org.owner.actor }, () =>
    db.tenant.auditEvent.findMany({
      where: { resourceId },
      orderBy: { id: 'asc' },
      select: { action: true },
    }),
  );
  return events.map((event) => event.action);
}

let first: PortalStudent;
let second: PortalStudent;
let ofB: PortalStudent;

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  app = await buildAuthApp(db, clock, {
    resolveSession: () => Promise.resolve(sessionOf(staff)),
    portal: { origin: 'http://localhost:5175', secureCookies: false, sendCode: codes.sender },
  });
  orgA = await createTestOrganisation(db, 'portal-records-a');
  orgB = await createTestOrganisation(db, 'portal-records-b');
  await setUpOrganisation(orgA);
  await setUpOrganisation(orgB);
  first = await portalStudent(orgA);
  second = await portalStudent(orgA);
  ofB = await portalStudent(orgB);
});

afterAll(async () => {
  await app.close();
  await db.disconnect();
});

describe('one student cannot reach another’s records', () => {
  it.each([
    ['a student of the same organisation', () => second],
    ['a student of another organisation', () => ofB],
  ])('as %s', async (_who, other) => {
    const intruder = other();
    const { item, ids } = await firstItem(first);
    const ticket = await portalOk<{ documentId: string }>(
      first,
      'POST',
      `/portal/documents/${item.id}/uploads`,
    );
    const agreement = await agreementOf(first);

    const attempts: [Method, string, unknown][] = [
      ['POST', `/portal/documents/${item.id}/uploads`, undefined],
      ['POST', `/portal/documents/uploads/${ticket.documentId}/complete`, undefined],
      ['GET', `/portal/documents/uploads/${ticket.documentId}/check`, undefined],
      [
        'POST',
        `/portal/agreement/${agreement.id}/sign`,
        { typedName: SYNTHETIC.studentName, confirmRead: true },
      ],
    ];
    for (const [method, url, body] of attempts) {
      const response = await asPortal(intruder.cookie, method, url, body);
      expect(response.json(), `${method} ${url}`).toMatchObject({
        error: { code: 'not_found' },
      });
    }
    expect((await agreementOf(first)).status).toBe('sent');
    const theirs = await firstItem(intruder);
    expect(theirs.ids.some((id) => ids.includes(id))).toBe(false);
    expect((await agreementOf(intruder)).id).not.toBe(agreement.id);
  });

  it('keeps messages, requests and profiles apart', async () => {
    await portalOk(first, 'POST', '/portal/messages', { body: 'Synthetic question one' });
    await portalOk(first, 'POST', '/portal/privacy/requests', {
      kind: 'correction',
      details: 'Synthetic correction',
    });
    await portalOk(first, 'PUT', '/portal/profile', {
      ...EMPTY_PROFILE,
      travel: [{ country: 'Synthetic Country', purpose: 'Tourism', year: 2020 }],
    });

    const messages = await portalOk<{ items: unknown[] }>(second, 'GET', '/portal/messages');
    expect(messages.items).toEqual([]);
    const privacy = await portalOk<{ openRequests: unknown[]; held: { profile: boolean } }>(
      second,
      'GET',
      '/portal/privacy',
    );
    expect(privacy.openRequests).toEqual([]);
    expect(privacy.held.profile).toBe(false);
    const exported = await portalOk<{ studentId: string; messages: unknown[] }>(
      second,
      'GET',
      '/portal/privacy/export',
    );
    expect(exported.studentId).toBe(second.studentId);
    expect(exported.messages).toEqual([]);
  });
});

describe('organisation A’s staff cannot reach organisation B’s portal records', () => {
  it('answers not_found for each staff route', async () => {
    const decided = await portalOk<{ dataRequestId: string }>(
      ofB,
      'POST',
      '/portal/privacy/requests',
      { kind: 'deletion', details: 'Synthetic deletion' },
    );
    const attempts: [Method, string, unknown][] = [
      ['GET', `/students/${ofB.studentId}/profile`, undefined],
      ['POST', `/students/${ofB.studentId}/profile/reveal-visa-history`, undefined],
      ['GET', `/students/${ofB.studentId}/messages`, undefined],
      ['POST', `/students/${ofB.studentId}/messages`, { body: 'Synthetic reply' }],
      ['GET', `/students/${ofB.studentId}/data-requests`, undefined],
      [
        'POST',
        `/data-requests/${decided.dataRequestId}/decide`,
        { status: 'done', note: 'Synthetic note' },
      ],
    ];
    for (const [method, url, body] of attempts) {
      const response = await asStaff(orgA.owner, method, url, body);
      expect(response.json(), `${method} ${url}`).toMatchObject({ error: { code: 'not_found' } });
    }
    const list = await staffOk<{ items: { id: string }[] }>(orgA.owner, 'GET', '/data-requests');
    expect(list.items.map((item) => item.id)).not.toContain(decided.dataRequestId);
  });

  it('limits a counsellor to their own students’ messages', async () => {
    const other = await staffOk<{ studentId: string }>(orgA.owner, 'POST', '/students', {
      fullName: SYNTHETIC.studentName,
      phone: syntheticPhone(),
      branchId: orgA.branchId,
      counsellorMemberId: orgA.owner.memberId,
    });
    const response = await asStaff(orgA.counsellor, 'GET', `/students/${other.studentId}/messages`);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('the student’s own work, end to end', () => {
  it('signs the agreement in the portal, which opens the onboarding gate with consent', async () => {
    const agreement = await agreementOf(first);
    await portalOk(first, 'POST', '/portal/consent', {
      noticeVersion: CONSENT_NOTICE.version,
      servicePurposeAccepted: true,
      crossBorderAccepted: true,
      aiReadingAccepted: false,
      givenBy: 'student',
    });
    await portalOk(first, 'POST', `/portal/agreement/${agreement.id}/sign`, {
      typedName: SYNTHETIC.studentName,
      confirmRead: true,
    });
    const again = await asPortal(first.cookie, 'POST', `/portal/agreement/${agreement.id}/sign`, {
      typedName: SYNTHETIC.studentName,
      confirmRead: true,
    });
    expect(again.json()).toMatchObject({ error: { code: 'conflict' } });

    const read = await staffOk<{ status: string; signatureMethod: string }>(
      orgA.counsellor,
      'GET',
      `/students/${first.studentId}/agreements/${agreement.id}`,
    );
    expect(read).toMatchObject({ status: 'signed', signatureMethod: 'portal_acceptance' });
    await staffOk(orgA.counsellor, 'POST', `/students/${first.studentId}/stage`, {
      stage: 'documents',
    });
    expect(await auditActions(orgA, agreement.id)).toContain('agreement.sign');
  });

  it('starts and completes an upload as the student', async () => {
    const { item } = await firstItem(second);
    const ticket = await portalOk<{ documentId: string }>(
      second,
      'POST',
      `/portal/documents/${item.id}/uploads`,
    );
    const completed = await portalOk<{ outcome: string }>(
      second,
      'POST',
      `/portal/documents/uploads/${ticket.documentId}/complete`,
    );
    expect(completed.outcome).toBe('pending');
    const uploader = await runWithContext({ requestId: 'test', actor: orgA.owner.actor }, () =>
      db.tenant.document.findUnique({
        where: { id: ticket.documentId },
        select: { uploaderKind: true, uploadedByStudentId: true },
      }),
    );
    expect(uploader).toEqual({ uploaderKind: 'student', uploadedByStudentId: second.studentId });
  });

  it('seals the visa history: masked for staff until an audited reveal', async () => {
    await portalOk(second, 'PUT', '/portal/profile', {
      ...EMPTY_PROFILE,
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
    const stored = await runWithContext({ requestId: 'test', actor: orgA.owner.actor }, () =>
      db.tenant.studentProfile.findFirst({
        where: { studentId: second.studentId },
        select: { visaHistorySealed: true },
      }),
    );
    expect(stored?.visaHistorySealed).not.toContain(SYNTHETIC_REFUSAL);
    const masked = await asStaff(orgA.counsellor, 'GET', `/students/${second.studentId}/profile`);
    expect(masked.json()).toMatchObject({ visaHistory: { isSet: true, count: 1 } });
    expect(masked.body).not.toContain(SYNTHETIC_REFUSAL);
    const revealed = await asStaff(
      orgA.counsellor,
      'POST',
      `/students/${second.studentId}/profile/reveal-visa-history`,
    );
    expect(revealed.body).toContain(SYNTHETIC_REFUSAL);
    const own = await portalOk<{ visaHistory: { refusalNote: string }[] }>(
      second,
      'GET',
      '/portal/profile',
    );
    expect(own.visaHistory[0]?.refusalNote).toBe(SYNTHETIC_REFUSAL);
    expect(await auditActions(orgA, second.studentId)).toEqual(
      expect.arrayContaining([
        'student_profile.update',
        'student_profile.reveal_visa_history',
        'student_profile.read_own',
      ]),
    );
  });

  it('gives the counsellor one reply task, and shows the reply on the student’s home', async () => {
    await portalOk(second, 'POST', '/portal/messages', { body: 'Synthetic question one' });
    await portalOk(second, 'POST', '/portal/messages', { body: 'Synthetic question two' });
    const tasks = await runWithContext({ requestId: 'test', actor: orgA.owner.actor }, () =>
      db.tenant.task.findMany({
        where: { studentId: second.studentId, state: 'open', title: REPLY_TASK_TITLE },
        select: { assigneeMemberId: true, createdByMemberId: true },
      }),
    );
    expect(tasks).toEqual([
      { assigneeMemberId: orgA.counsellor.memberId, createdByMemberId: SYSTEM_ACTOR_ID },
    ]);
    await staffOk(orgA.counsellor, 'POST', `/students/${second.studentId}/messages`, {
      body: 'Synthetic reply',
    });
    const home = await portalOk<{
      nextSteps: { kind: string }[];
      latestMessages: { body: string; authorName: string }[];
    }>(second, 'GET', '/portal/home');
    expect(home.latestMessages[0]).toMatchObject({ body: 'Synthetic reply' });
    expect(home.nextSteps.map((next) => next.kind)).toContain('read_messages');
  });

  it('files a complaint as a portal grievance in the owner’s register', async () => {
    const { grievanceId } = await portalOk<{ grievanceId: string }>(
      second,
      'POST',
      '/portal/complaints',
      { summary: 'Synthetic complaint' },
    );
    const grievance = await staffOk<{ channel: string; student: { id: string } }>(
      orgA.owner,
      'GET',
      `/grievances/${grievanceId}`,
    );
    expect(grievance).toMatchObject({ channel: 'portal', student: { id: second.studentId } });
    expect(await auditActions(orgA, grievanceId)).toEqual(['grievance.create']);
  });

  it('lets the owner decide a request once, and shows the decision to the student', async () => {
    const { dataRequestId } = await portalOk<{ dataRequestId: string }>(
      second,
      'POST',
      '/portal/privacy/requests',
      { kind: 'deletion', details: 'Synthetic deletion request' },
    );
    const forbidden = await asStaff(
      orgA.manager,
      'POST',
      `/data-requests/${dataRequestId}/decide`,
      {
        status: 'done',
        note: 'Synthetic note',
      },
    );
    expect(forbidden.json()).toMatchObject({ error: { code: 'forbidden' } });
    await staffOk(orgA.owner, 'POST', `/data-requests/${dataRequestId}/decide`, {
      status: 'declined',
      note: 'Synthetic decision note',
    });
    const again = await asStaff(orgA.owner, 'POST', `/data-requests/${dataRequestId}/decide`, {
      status: 'done',
      note: 'Synthetic note',
    });
    expect(again.json()).toMatchObject({ error: { code: 'conflict' } });
    const exported = await portalOk<{ dataRequests: { id: string; status: string }[] }>(
      second,
      'GET',
      '/portal/privacy/export',
    );
    expect(exported.dataRequests.find((request) => request.id === dataRequestId)).toMatchObject({
      status: 'declined',
    });
    const privacy = await portalOk<{
      openRequests: { id: string }[];
      decidedRequests: { id: string; status: string; decisionNote: string | null }[];
    }>(second, 'GET', '/portal/privacy');
    expect(privacy.openRequests.map((request) => request.id)).not.toContain(dataRequestId);
    expect(privacy.decidedRequests.find((request) => request.id === dataRequestId)).toEqual({
      id: dataRequestId,
      kind: 'deletion',
      status: 'declined',
      decisionNote: 'Synthetic decision note',
      decidedAt: expect.any(String) as unknown,
    });
    expect(await auditActions(orgA, second.studentId)).toContain('privacy.export');
  });

  it('shows the payment instructions the owner wrote', async () => {
    const payments = await portalOk<{ paymentInstructions: string | null }>(
      second,
      'GET',
      '/portal/payments',
    );
    expect(payments.paymentInstructions).toContain('Synthetic Bank');
  });
});
