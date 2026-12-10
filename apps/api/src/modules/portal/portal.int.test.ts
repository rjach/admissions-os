import { randomBytes } from 'node:crypto';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { runWithContext, type Actor } from '../../platform/context';
import { createDatabase, type Database } from '../../platform/db/database';
import { MAX_CODE_ATTEMPTS } from '../../platform/portal-auth/portal-code';
import {
  PORTAL_COOKIE_NAME,
  PORTAL_IDLE_TIMEOUT_MS,
} from '../../platform/portal-auth/portal-session';
import {
  buildAuthApp,
  FROM_PORTAL,
  FROM_WEB_APP,
  PORTAL_ORIGIN,
  TestClock,
} from '../../test/auth-harness';
import { createCapturingCodeSender } from '../../test/fake-code-sender';
import { SYNTHETIC } from '../../test/synthetic';
import {
  createTestOrganisation,
  recordSignedAgreement,
  syntheticPhone,
  type TestMember,
  type TestOrganisation,
} from '../../test/tenant-harness';
import { sessionOf } from '../../test/session-actor';
import { CONSENT_NOTICE, createAiConsentCheck } from '../consent';

/**
 * The student portal against the real database, through the real routes:
 * staff invite a student, the student signs in with a code, consents and
 * withdraws. Organisation A's staff, tokens and sessions cannot reach
 * organisation B's student or portal records.
 */

let db: Database;
let app: FastifyInstance;
const clock = new TestClock();
const codes = createCapturingCodeSender();
let staff: Actor | null = null;
let orgA: TestOrganisation;
let orgB: TestOrganisation;

const consentBody = {
  noticeVersion: CONSENT_NOTICE.version,
  servicePurposeAccepted: true,
  crossBorderAccepted: true,
  aiReadingAccepted: true,
  givenBy: 'student',
};

function syntheticAddress(): string {
  const [a = 0, b = 0, c = 0] = randomBytes(3);
  return `10.${String(a)}.${String(b)}.${String(c)}`;
}

function uniqueEmail(): string {
  return `nobody+${randomBytes(4).toString('hex')}@synthetic.invalid`;
}

function asStaff(
  member: TestMember | null,
  method: 'GET' | 'POST',
  url: string,
  body?: Record<string, unknown>,
) {
  staff = member?.actor ?? null;
  return app.inject({
    method,
    url: `/api${url}`,
    headers: FROM_WEB_APP,
    ...(body ? { payload: body } : {}),
  });
}

function asPortal(
  method: 'GET' | 'POST',
  url: string,
  options: { cookie?: string; body?: Record<string, unknown> } = {},
) {
  staff = null;
  return app.inject({
    method,
    url: `/api${url}`,
    headers: { ...FROM_PORTAL, ...(options.cookie ? { cookie: options.cookie } : {}) },
    // A different address per request, so the per-address rate limit does not stand in
    // for the per-code and per-account limits these tests are about.
    remoteAddress: syntheticAddress(),
    ...(options.body ? { payload: options.body } : {}),
  });
}

function portalCookieFrom(response: LightMyRequestResponse): string {
  const cookie = response.cookies.find((candidate) => candidate.name === PORTAL_COOKIE_NAME);
  if (!cookie?.value)
    throw new Error(`No portal cookie in a ${String(response.statusCode)} response`);
  return `${PORTAL_COOKIE_NAME}=${cookie.value}`;
}

async function createStudent(
  org: TestOrganisation,
  email: string | null = uniqueEmail(),
  dateOfBirth?: string,
) {
  const response = await asStaff(org.owner, 'POST', '/students', {
    fullName: SYNTHETIC.studentName,
    phone: syntheticPhone(),
    branchId: org.branchId,
    counsellorMemberId: org.counsellor.memberId,
    ...(email ? { email } : {}),
    ...(dateOfBirth ? { dateOfBirth } : {}),
  });
  if (response.statusCode !== 200) throw new Error(`create student: ${response.body}`);
  return response.json<{ studentId: string }>().studentId;
}

async function invite(org: TestOrganisation, studentId: string) {
  const response = await asStaff(org.counsellor, 'POST', `/students/${studentId}/portal-invite`);
  if (response.statusCode !== 200) throw new Error(`invite: ${response.body}`);
  const body = response.json<{ inviteUrl: string; accountId: string }>();
  return { ...body, token: body.inviteUrl.slice(body.inviteUrl.indexOf('#token=') + 7) };
}

/** Invites a new student and signs them in through the invite, as a browser would. */
async function signedInStudent(org: TestOrganisation, email = uniqueEmail(), dateOfBirth?: string) {
  const studentId = await createStudent(org, email, dateOfBirth);
  const invited = await invite(org, studentId);
  const started = await asPortal('POST', '/portal/auth/invite/start', {
    body: { token: invited.token },
  });
  if (started.statusCode !== 200) throw new Error(`invite start: ${started.body}`);
  const verified = await asPortal('POST', '/portal/auth/invite/verify', {
    body: { token: invited.token, code: codes.lastCodeFor(invited.accountId) },
  });
  if (verified.statusCode !== 200) throw new Error(`invite verify: ${verified.body}`);
  return { studentId, email, accountId: invited.accountId, cookie: portalCookieFrom(verified) };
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

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  app = await buildAuthApp(db, clock, {
    resolveSession: () => Promise.resolve(sessionOf(staff)),
    portal: { origin: PORTAL_ORIGIN, secureCookies: false, sendCode: codes.sender },
  });
  orgA = await createTestOrganisation(db, 'portal-a');
  orgB = await createTestOrganisation(db, 'portal-b');
});

afterAll(async () => {
  await app.close();
  await db.disconnect();
});

describe('organisation A’s staff cannot reach organisation B’s student', () => {
  let studentOfB = '';

  beforeAll(async () => {
    studentOfB = await createStudent(orgB);
    await invite(orgB, studentOfB);
  });

  it.each<[string, 'GET' | 'POST', string, Record<string, unknown> | undefined]>([
    ['invite', 'POST', '/portal-invite', undefined],
    ['read the portal panel', 'GET', '/portal', undefined],
    ['disable the account', 'POST', '/portal/disable', undefined],
    ['record a paper consent', 'POST', '/consents', consentBody],
  ])('cannot %s', async (_what, method, path, body) => {
    const response = await asStaff(orgA.owner, method, `/students/${studentOfB}${path}`, body);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    const panel = await asStaff(orgB.owner, 'GET', `/students/${studentOfB}/portal`);
    expect(panel.json()).toMatchObject({
      account: { status: 'invited' },
      signInUrl: `${PORTAL_ORIGIN}/sign-in/${orgB.orgId}`,
      consent: null,
    });
  });
});

describe('record scope inside one organisation', () => {
  it('lets a counsellor invite only the students they counsel', async () => {
    const notTheirs = await createStudent(orgA);
    await asStaff(orgA.owner, 'POST', `/students/${notTheirs}/assign`, {
      counsellorMemberId: orgA.owner.memberId,
    });
    const response = await asStaff(orgA.counsellor, 'POST', `/students/${notTheirs}/portal-invite`);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('refuses front desk with forbidden', async () => {
    const studentId = await createStudent(orgA);
    const response = await asStaff(orgA.frontDesk, 'POST', `/students/${studentId}/portal-invite`);
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });
});

describe('invite, sign in, consent and withdraw', () => {
  it('walks a student from invite to consent, unlocking the onboarding gate, then closes it', async () => {
    const student = await signedInStudent(orgA);

    const me = await asPortal('GET', '/portal/me', { cookie: student.cookie });
    expect(me.json()).toMatchObject({
      firstName: 'Synthetic',
      organisationName: expect.stringContaining('Synthetic portal-a') as unknown,
      signInUrl: `${PORTAL_ORIGIN}/sign-in/${orgA.orgId}`,
      stage: 'onboarding',
      consent: { current: false },
    });

    await recordSignedAgreement(db, orgA, student.studentId);
    const blocked = await asStaff(orgA.counsellor, 'POST', `/students/${student.studentId}/stage`, {
      stage: 'documents',
    });
    expect(blocked.json()).toMatchObject({
      error: { code: 'conflict', issues: [{ path: 'gate', message: 'current_consent' }] },
    });

    const consented = await asPortal('POST', '/portal/consent', {
      cookie: student.cookie,
      body: consentBody,
    });
    expect(consented.statusCode).toBe(200);
    const hasAiConsent = createAiConsentCheck(db);
    const askAi = () =>
      runWithContext({ requestId: 'test', actor: orgA.owner.actor }, () =>
        hasAiConsent({
          orgId: orgA.orgId,
          studentId: student.studentId,
          purposeId: 'document.extract',
        }),
      );
    expect(await askAi()).toBe(true);

    const panel = await asStaff(orgA.counsellor, 'GET', `/students/${student.studentId}/portal`);
    expect(panel.json()).toMatchObject({
      account: { status: 'active' },
      consent: { channel: 'portal', givenBy: 'student', aiReadingAccepted: true },
      hasCurrentConsent: true,
    });

    const withdrawn = await asPortal('POST', '/portal/consent/withdraw', {
      cookie: student.cookie,
    });
    expect(withdrawn.statusCode).toBe(200);
    expect(await askAi()).toBe(false);
    const stillBlocked = await asStaff(
      orgA.counsellor,
      'POST',
      `/students/${student.studentId}/stage`,
      { stage: 'documents' },
    );
    expect(stillBlocked.json()).toMatchObject({ error: { code: 'conflict' } });

    const paper = await asStaff(
      orgA.counsellor,
      'POST',
      `/students/${student.studentId}/consents`,
      {
        ...consentBody,
        aiReadingAccepted: false,
        givenBy: 'guardian',
        guardianName: 'Synthetic Guardian',
      },
    );
    expect(paper.statusCode).toBe(200);
    expect(await askAi()).toBe(false);
    const moved = await asStaff(orgA.counsellor, 'POST', `/students/${student.studentId}/stage`, {
      stage: 'documents',
    });
    expect(moved.statusCode).toBe(200);

    expect(await auditActions(orgA, student.studentId)).toEqual(
      expect.arrayContaining([
        'portal.invite',
        'portal.invite_accept',
        'consent.give',
        'consent.withdraw',
        'consent.record',
      ]),
    );
  });

  it('needs a guardian for a student under 18, carries the guardian over on an AI change, and gives the counsellor a task on withdrawal', async () => {
    // Synthetic: ten years before the test clock, so clearly under 18.
    const tenYearsAgo = `${String(clock.now().getUTCFullYear() - 10)}-06-15`;
    const student = await signedInStudent(orgA, uniqueEmail(), tenYearsAgo);
    const other = await signedInStudent(orgB);
    await asPortal('POST', '/portal/consent', { cookie: other.cookie, body: consentBody });

    const self = await asPortal('POST', '/portal/consent', {
      cookie: student.cookie,
      body: consentBody,
    });
    expect(self.json()).toMatchObject({
      error: { code: 'invalid_input', issues: [{ path: 'body.givenBy' }] },
    });
    expect(self.body).not.toContain(tenYearsAgo);
    const paperSelf = await asStaff(
      orgA.counsellor,
      'POST',
      `/students/${student.studentId}/consents`,
      consentBody,
    );
    expect(paperSelf.json()).toMatchObject({ error: { code: 'invalid_input' } });

    const guardian = await asPortal('POST', '/portal/consent', {
      cookie: student.cookie,
      body: { ...consentBody, givenBy: 'guardian', guardianName: 'Synthetic Guardian' },
    });
    expect(guardian.statusCode).toBe(200);

    const changed = await asPortal('POST', '/portal/consent/ai-reading', {
      cookie: student.cookie,
      body: { aiReadingAccepted: false },
    });
    expect(changed.statusCode).toBe(200);
    const panel = await asStaff(orgA.counsellor, 'GET', `/students/${student.studentId}/portal`);
    expect(panel.json()).toMatchObject({
      consent: { givenBy: 'guardian', aiReadingAccepted: false, channel: 'portal' },
      hasCurrentConsent: true,
    });
    // Organisation B's student, consented with AI reading, is untouched.
    const otherPanel = await asStaff(orgB.owner, 'GET', `/students/${other.studentId}/portal`);
    expect(otherPanel.json()).toMatchObject({ consent: { aiReadingAccepted: true } });

    const withdrawn = await asPortal('POST', '/portal/consent/withdraw', {
      cookie: student.cookie,
    });
    expect(withdrawn.statusCode).toBe(200);
    const tasks = await runWithContext({ requestId: 'test', actor: orgA.owner.actor }, () =>
      db.tenant.task.findMany({
        where: { studentId: student.studentId, state: 'open' },
        select: { title: true, assigneeMemberId: true },
      }),
    );
    expect(tasks).toEqual([
      { title: 'Consent withdrawn: review the file', assigneeMemberId: orgA.counsellor.memberId },
    ]);
    const noConsent = await asPortal('POST', '/portal/consent/ai-reading', {
      cookie: student.cookie,
      body: { aiReadingAccepted: true },
    });
    expect(noConsent.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(await auditActions(orgA, student.studentId)).toEqual(
      expect.arrayContaining(['consent.give', 'consent.ai_change', 'consent.withdraw']),
    );
  });

  it('masks the email the code went to and never sends it to the browser', async () => {
    const email = uniqueEmail();
    const studentId = await createStudent(orgA, email);
    const invited = await invite(orgA, studentId);
    const started = await asPortal('POST', '/portal/auth/invite/start', {
      body: { token: invited.token },
    });
    expect(started.json()).toMatchObject({ maskedEmail: 'n•••@synthetic.invalid' });
    expect(started.body).not.toContain(email);
  });

  it('uses an invite once', async () => {
    const studentId = await createStudent(orgA);
    const invited = await invite(orgA, studentId);
    await asPortal('POST', '/portal/auth/invite/start', { body: { token: invited.token } });
    const code = codes.lastCodeFor(invited.accountId);
    const first = await asPortal('POST', '/portal/auth/invite/verify', {
      body: { token: invited.token, code },
    });
    expect(first.statusCode).toBe(200);
    const again = await asPortal('POST', '/portal/auth/invite/start', {
      body: { token: invited.token },
    });
    expect(again.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('signs in again later with the email and a new code', async () => {
    const student = await signedInStudent(orgA);
    const started = await asPortal('POST', '/portal/auth/sign-in/start', {
      body: { organisationId: orgA.orgId, email: student.email },
    });
    expect(started.json()).toEqual({ next: 'enter_code' });
    const verified = await asPortal('POST', '/portal/auth/sign-in/verify', {
      body: {
        organisationId: orgA.orgId,
        email: student.email,
        code: codes.lastCodeFor(student.accountId),
      },
    });
    expect(verified.statusCode).toBe(200);
    const me = await asPortal('GET', '/portal/me', { cookie: portalCookieFrom(verified) });
    expect(me.statusCode).toBe(200);
  });

  it('answers sign-in start the same for an unknown email, and sends nothing', async () => {
    const before = codes.sent.length;
    const response = await asPortal('POST', '/portal/auth/sign-in/start', {
      body: { organisationId: orgA.orgId, email: uniqueEmail() },
    });
    expect(response.json()).toEqual({ next: 'enter_code' });
    expect(codes.sent.length).toBe(before);
  });

  it('signs out, and the cookie no longer works', async () => {
    const student = await signedInStudent(orgA);
    await asPortal('POST', '/portal/auth/sign-out', { cookie: student.cookie });
    const me = await asPortal('GET', '/portal/me', { cookie: student.cookie });
    expect(me.statusCode).toBe(401);
  });
});

describe('one-time code limits', () => {
  it('clears the code after five wrong tries, so even the right one then fails', async () => {
    const student = await signedInStudent(orgA);
    await asPortal('POST', '/portal/auth/sign-in/start', {
      body: { organisationId: orgA.orgId, email: student.email },
    });
    const right = codes.lastCodeFor(student.accountId);
    const wrong = right === '000000' ? '111111' : '000000';
    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
      const response = await asPortal('POST', '/portal/auth/sign-in/verify', {
        body: { organisationId: orgA.orgId, email: student.email, code: wrong },
      });
      expect(response.json()).toMatchObject({ error: { code: 'unauthenticated' } });
    }
    const late = await asPortal('POST', '/portal/auth/sign-in/verify', {
      body: { organisationId: orgA.orgId, email: student.email, code: right },
    });
    expect(late.json()).toMatchObject({ error: { code: 'unauthenticated' } });
    const audited = await auditActions(orgA, student.accountId);
    expect(audited.filter((action) => action === 'portal.code_failed')).toHaveLength(5);
    expect(audited).toContain('portal.code_exhausted');
  });

  it('checks no more than five of ten parallel guesses', async () => {
    const student = await signedInStudent(orgA);
    await asPortal('POST', '/portal/auth/sign-in/start', {
      body: { organisationId: orgA.orgId, email: student.email },
    });
    const right = codes.lastCodeFor(student.accountId);
    const wrong = right === '000000' ? '111111' : '000000';
    await Promise.all(
      Array.from({ length: 10 }, () =>
        asPortal('POST', '/portal/auth/sign-in/verify', {
          body: { organisationId: orgA.orgId, email: student.email, code: wrong },
        }),
      ),
    );
    const failures = (await auditActions(orgA, student.accountId)).filter(
      (action) => action === 'portal.code_failed',
    );
    expect(failures.length).toBeLessThanOrEqual(MAX_CODE_ATTEMPTS);
  });

  it('refuses a code after ten minutes', async () => {
    const student = await signedInStudent(orgA);
    await asPortal('POST', '/portal/auth/sign-in/start', {
      body: { organisationId: orgA.orgId, email: student.email },
    });
    clock.advance(10 * 60_000);
    const late = await asPortal('POST', '/portal/auth/sign-in/verify', {
      body: {
        organisationId: orgA.orgId,
        email: student.email,
        code: codes.lastCodeFor(student.accountId),
      },
    });
    expect(late.json()).toMatchObject({ error: { code: 'unauthenticated' } });
  });
});

describe('sessions', () => {
  it('ends a session after 30 minutes idle', async () => {
    const student = await signedInStudent(orgA);
    clock.advance(PORTAL_IDLE_TIMEOUT_MS);
    const me = await asPortal('GET', '/portal/me', { cookie: student.cookie });
    expect(me.statusCode).toBe(401);
  });

  it('ends every session when staff disable the account, and invites again to re-open it', async () => {
    const student = await signedInStudent(orgA);
    const disabled = await asStaff(
      orgA.counsellor,
      'POST',
      `/students/${student.studentId}/portal/disable`,
    );
    expect(disabled.json()).toMatchObject({ status: 'disabled' });
    expect((await asPortal('GET', '/portal/me', { cookie: student.cookie })).statusCode).toBe(401);
    const signIn = await asPortal('POST', '/portal/auth/sign-in/start', {
      body: { organisationId: orgA.orgId, email: student.email },
    });
    expect(signIn.json()).toEqual({ next: 'enter_code' });
    const reinvited = await asStaff(
      orgA.counsellor,
      'POST',
      `/students/${student.studentId}/portal-invite`,
    );
    expect(reinvited.statusCode).toBe(200);
  });

  it('never lets a portal cookie act on a staff route', async () => {
    const student = await signedInStudent(orgA);
    const response = await app.inject({
      method: 'GET',
      url: `/api/students/${student.studentId}`,
      headers: { cookie: student.cookie },
    });
    expect(response.statusCode).toBe(401);
  });
});

describe('organisation A’s tokens and sessions cannot reach organisation B', () => {
  it('refuses A’s invite token rewritten to name organisation B', async () => {
    const studentId = await createStudent(orgA);
    const invited = await invite(orgA, studentId);
    const swapped = invited.token.replace(orgA.orgId, orgB.orgId);
    const response = await asPortal('POST', '/portal/auth/invite/start', {
      body: { token: swapped },
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('refuses A’s session cookie rewritten to name organisation B', async () => {
    const student = await signedInStudent(orgA);
    const swapped = student.cookie.replace(orgA.orgId, orgB.orgId);
    const response = await asPortal('GET', '/portal/me', { cookie: swapped });
    expect(response.statusCode).toBe(401);
  });

  it('does not sign in to organisation B with an email whose account is in A', async () => {
    const student = await signedInStudent(orgA);
    await asPortal('POST', '/portal/auth/sign-in/start', {
      body: { organisationId: orgA.orgId, email: student.email },
    });
    const response = await asPortal('POST', '/portal/auth/sign-in/verify', {
      body: {
        organisationId: orgB.orgId,
        email: student.email,
        code: codes.lastCodeFor(student.accountId),
      },
    });
    expect(response.json()).toMatchObject({ error: { code: 'unauthenticated' } });
  });

  it('keeps a student’s portal reads to their own record', async () => {
    const student = await signedInStudent(orgA);
    const other = await signedInStudent(orgA);
    await asPortal('POST', '/portal/consent', { cookie: other.cookie, body: consentBody });
    const me = await asPortal('GET', '/portal/me', { cookie: student.cookie });
    expect(me.json()).toMatchObject({ consent: { current: false } });
  });
});
