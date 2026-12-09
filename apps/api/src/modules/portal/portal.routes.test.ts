import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { deriveFieldKey, sealField } from '../../platform/field-encryption';
import { createFakeStorage } from '../../test/fake-storage';
import type { StudentActor } from '../../platform/context';
import { buildApp } from '../../platform/http/app';
import { createPortalRoutes } from '../../platform/http/portal-route';
import { createLogger } from '../../platform/logger';
import type { PortalAuth } from '../../platform/portal-auth/portal-auth';
import { PORTAL_COOKIE_NAME } from '../../platform/portal-auth/portal-session';
import { hashToken } from '../../platform/auth/tokens';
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
import { SYNTHETIC } from '../../test/synthetic';
import { CONSENT_NOTICE } from '../consent';
import { CONSENT_WITHDRAWN_TASK_TITLE } from './portal-me.service';
import { portalStaffRoutes, studentPortalRoutes } from './portal.routes';

const NOW = new Date('2026-12-08T10:00:00.000Z');
const PORTAL_ORIGIN = 'http://localhost:5175';
const ACCOUNT = '111111111111111111111111';
const CONSENT_ID = '222222222222222222222222';
const FIELD_KEY = deriveFieldKey(randomBytes(32));
const routes = portalStaffRoutes({
  clock: () => NOW,
  portalOrigin: PORTAL_ORIGIN,
  fieldKey: FIELD_KEY,
});

// NOW is 2026-12-08. Synthetic dates of birth: one day short of 18, and 18 on the day.
const UNDER_18_DOB = '2008-12-09';
const EXACTLY_18_DOB = '2008-12-08';

/** The student row the under-18 check reads: the date of birth sealed as stored. */
function sealedBirthRow(dateOfBirth: string | null) {
  return {
    dateOfBirthSealed:
      dateOfBirth === null
        ? null
        : sealField(FIELD_KEY, dateOfBirth, { orgId: ORG, model: 'Student', field: 'dateOfBirth' }),
  };
}

const consentBody = {
  noticeVersion: CONSENT_NOTICE.version,
  servicePurposeAccepted: true,
  crossBorderAccepted: true,
  aiReadingAccepted: false,
  givenBy: 'student',
};

describeRouteContracts(routes, [
  {
    name: 'POST /students/:studentId/portal-invite',
    method: 'POST',
    url: `/students/${RECORD}/portal-invite`,
    action: 'portal.invite',
    invalid: { url: '/students/SYNTHETIC-ID/portal-invite', echo: 'SYNTHETIC-ID' },
    readsRecord: true,
  },
  {
    name: 'GET /students/:studentId/portal',
    method: 'GET',
    url: `/students/${RECORD}/portal`,
    action: 'student.read',
    invalid: { url: '/students/SYNTHETIC-ID/portal', echo: 'SYNTHETIC-ID' },
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/portal/disable',
    method: 'POST',
    url: `/students/${RECORD}/portal/disable`,
    action: 'portal.invite',
    invalid: { url: '/students/SYNTHETIC-ID/portal/disable', echo: 'SYNTHETIC-ID' },
    readsRecord: true,
  },
  {
    name: 'POST /students/:studentId/consents',
    method: 'POST',
    url: `/students/${RECORD}/consents`,
    action: 'consent.record',
    body: consentBody,
    invalid: {
      body: { ...consentBody, givenBy: 'guardian', guardianName: 'SYNTHETIC-GUARDIAN', orgId: ORG },
      echo: 'SYNTHETIC-GUARDIAN',
    },
    readsRecord: true,
  },
]);

function withStudent(fake: Fake, email: string | null = SYNTHETIC.email): Fake {
  fake.tenant.student?.findFirst?.mockResolvedValue({
    id: RECORD,
    branchId: BRANCH,
    stage: 'onboarding',
    leadId: null,
  });
  fake.tenant.student?.findUnique?.mockResolvedValue({ email });
  return fake;
}

describe('POST /students/:studentId/portal-invite', () => {
  const invite = (fake: Fake, role: Parameters<typeof actorAs>[0] = 'counsellor') =>
    call(routes, fake, actorAs(role), {
      method: 'POST',
      url: `/students/${RECORD}/portal-invite`,
    });

  it('limits a counsellor to the students they counsel', async () => {
    const fake = withStudent(fakeWithMember());
    await invite(fake);
    const where = JSON.stringify(fake.tenant.student?.findFirst?.mock.calls[0]?.[0]);
    expect(where).toContain(`"counsellorMemberId":"${ME}"`);
  });

  it('limits a branch manager to their branches', async () => {
    const fake = withStudent(fakeWithMember());
    await invite(fake, 'branch_manager');
    const where = JSON.stringify(fake.tenant.student?.findFirst?.mock.calls[0]?.[0]);
    expect(where).toContain(`"branchId":{"in":["${BRANCH}"]}`);
  });

  it('returns the link once, with the token in the fragment, and stores only its hash', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.portalAccount?.create?.mockResolvedValue({ id: ACCOUNT });
    const response = await invite(fake);
    const body = response.json<{ inviteUrl: string; expiresAt: string }>();
    expect(Object.keys(body).sort()).toEqual(['accountId', 'expiresAt', 'inviteUrl', 'studentId']);
    expect(body.inviteUrl).toMatch(
      new RegExp(`^${PORTAL_ORIGIN}/invite#token=${ORG}\\.${ACCOUNT}\\.[A-Za-z0-9_-]{43}$`),
    );
    expect(body.expiresAt).toBe(new Date(NOW.getTime() + 72 * 60 * 60_000).toISOString());
    const secret = body.inviteUrl.split('.').at(-1) ?? '';
    const created = fake.tenant.portalAccount?.create?.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(created.data).toMatchObject({
      orgId: ORG,
      studentId: RECORD,
      email: SYNTHETIC.email,
      status: 'invited',
      inviteTokenHash: hashToken(secret),
      invitedByMemberId: ME,
    });
    expect(JSON.stringify(created)).not.toContain(secret);
    expect(auditActionsOf(fake.tenant)).toEqual(['portal.invite']);
  });

  it('refuses a student with no email', async () => {
    const fake = withStudent(fakeWithMember(), null);
    const response = await invite(fake);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('refuses a student who already uses the portal', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.portalAccount?.findFirst?.mockResolvedValue({
      id: ACCOUNT,
      status: 'active',
      inviteResentAt: [],
    });
    expect((await invite(fake)).json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('refuses an email another student’s account uses', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.portalAccount?.count?.mockResolvedValue(1);
    expect((await invite(fake)).json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('sends an invite again with a new secret, and refuses past five resends a day', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.portalAccount?.findFirst?.mockResolvedValue({
      id: ACCOUNT,
      status: 'invited',
      inviteResentAt: [NOW, NOW, NOW, NOW],
    });
    fake.tenant.portalAccount?.update?.mockResolvedValue({ id: ACCOUNT });
    expect((await invite(fake)).statusCode).toBe(200);
    const update = fake.tenant.portalAccount?.update?.mock.calls[0]?.[0] as {
      data: { inviteResentAt: Date[]; codeHash: null; inviteFailedAttemptCount: number };
    };
    expect(update.data.inviteResentAt).toHaveLength(5);
    expect(update.data.codeHash).toBeNull();
    expect(update.data.inviteFailedAttemptCount).toBe(0);

    fake.tenant.portalAccount?.findFirst?.mockResolvedValue({
      id: ACCOUNT,
      status: 'invited',
      inviteResentAt: [NOW, NOW, NOW, NOW, NOW],
    });
    expect((await invite(fake)).json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('answers unavailable when the portal is not configured', async () => {
    const fake = withStudent(fakeWithMember());
    const portalOff = portalStaffRoutes({
      clock: () => NOW,
      portalOrigin: undefined,
      fieldKey: FIELD_KEY,
    });
    const response = await call(portalOff, fake, actorAs('owner'), {
      method: 'POST',
      url: `/students/${RECORD}/portal-invite`,
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ error: { code: 'unavailable' } });
  });
});

describe('GET /students/:studentId/portal', () => {
  it('shows the account and the latest consent, and nothing else', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.portalAccount?.findFirst?.mockResolvedValue({
      id: ACCOUNT,
      status: 'active',
      inviteExpiresAt: null,
      lastSignInAt: NOW,
      email: SYNTHETIC.email,
    });
    fake.tenant.consentRecord?.findFirst?.mockResolvedValue({
      id: CONSENT_ID,
      noticeVersion: CONSENT_NOTICE.version,
      servicePurposeAccepted: true,
      crossBorderAccepted: true,
      aiReadingAccepted: true,
      givenBy: 'guardian',
      channel: 'paper',
      acceptedAt: NOW,
      withdrawnAt: null,
      guardianName: SYNTHETIC.studentName,
    });
    const response = await call(routes, fake, actorAs('documentation_officer'), {
      method: 'GET',
      url: `/students/${RECORD}/portal`,
    });
    expect(response.json()).toEqual({
      studentId: RECORD,
      account: {
        id: ACCOUNT,
        status: 'active',
        inviteExpiresAt: null,
        lastSignInAt: NOW.toISOString(),
      },
      signInUrl: `${PORTAL_ORIGIN}/sign-in/${ORG}`,
      consent: {
        id: CONSENT_ID,
        noticeVersion: CONSENT_NOTICE.version,
        servicePurposeAccepted: true,
        crossBorderAccepted: true,
        aiReadingAccepted: true,
        givenBy: 'guardian',
        channel: 'paper',
        acceptedAt: NOW.toISOString(),
        withdrawnAt: null,
      },
      hasCurrentConsent: true,
      currentNoticeVersion: CONSENT_NOTICE.version,
    });
    expect(response.body).not.toContain(SYNTHETIC.email);
  });

  it('gives no sign-in link before the student is invited', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.portalAccount?.findFirst?.mockResolvedValue(null);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: `/students/${RECORD}/portal`,
    });
    expect(response.json()).toMatchObject({ account: null, signInUrl: null });
  });

  it('gives no sign-in link when the portal is not configured', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.portalAccount?.findFirst?.mockResolvedValue({
      id: ACCOUNT,
      status: 'invited',
      inviteExpiresAt: NOW,
      lastSignInAt: null,
    });
    const portalOff = portalStaffRoutes({
      clock: () => NOW,
      portalOrigin: undefined,
      fieldKey: FIELD_KEY,
    });
    const response = await call(portalOff, fake, actorAs('owner'), {
      method: 'GET',
      url: `/students/${RECORD}/portal`,
    });
    expect(response.json()).toMatchObject({ account: { status: 'invited' }, signInUrl: null });
  });
});

describe('POST /students/:studentId/portal/disable', () => {
  it('disables the account, ends its sessions and audits', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.portalAccount?.findFirst?.mockResolvedValue({ id: ACCOUNT, status: 'active' });
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `/students/${RECORD}/portal/disable`,
    });
    expect(response.json()).toEqual({ studentId: RECORD, accountId: ACCOUNT, status: 'disabled' });
    expect(fake.tenant.portalSession?.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ portalAccountId: ACCOUNT }) as unknown,
        data: { revokedAt: NOW },
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['portal.disable']);
  });

  it('answers not_found when the student has no account', async () => {
    const fake = withStudent(fakeWithMember());
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/students/${RECORD}/portal/disable`,
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('refuses an account already disabled', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.portalAccount?.findFirst?.mockResolvedValue({ id: ACCOUNT, status: 'disabled' });
    fake.tenant.portalAccount?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `/students/${RECORD}/portal/disable`,
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });
});

describe('POST /students/:studentId/consents', () => {
  const record = (fake: Fake, body: Record<string, unknown>) =>
    call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `/students/${RECORD}/consents`,
      body,
    });

  it('records a paper consent by the member, and audits', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.consentRecord?.create?.mockResolvedValue({ id: CONSENT_ID });
    const response = await record(fake, {
      ...consentBody,
      givenBy: 'guardian',
      guardianName: SYNTHETIC.studentName,
    });
    expect(response.json()).toEqual({ studentId: RECORD, consentId: CONSENT_ID });
    expect(fake.tenant.consentRecord?.create?.mock.calls[0]?.[0]).toMatchObject({
      data: {
        orgId: ORG,
        studentId: RECORD,
        channel: 'paper',
        recordedByMemberId: ME,
        givenBy: 'guardian',
        acceptedAt: NOW,
      },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['consent.record']);
  });

  it('refuses the student’s own paper consent at 17 years and 364 days, without the date', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.student?.findUnique?.mockResolvedValue(sealedBirthRow(UNDER_18_DOB));
    const response = await record(fake, consentBody);
    expect(response.json()).toMatchObject({
      error: { code: 'invalid_input', issues: [{ path: 'body.givenBy' }] },
    });
    expect(response.body).not.toContain(UNDER_18_DOB);
    expect(fake.tenant.consentRecord?.create).not.toHaveBeenCalled();
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('records the student’s own paper consent on their 18th birthday', async () => {
    const fake = withStudent(fakeWithMember());
    fake.tenant.student?.findUnique?.mockResolvedValue(sealedBirthRow(EXACTLY_18_DOB));
    fake.tenant.consentRecord?.create?.mockResolvedValue({ id: CONSENT_ID });
    const response = await record(fake, consentBody);
    expect(response.json()).toEqual({ studentId: RECORD, consentId: CONSENT_ID });
    expect(auditActionsOf(fake.tenant)).toEqual(['consent.record']);
  });

  it('refuses a consent to an older notice', async () => {
    const fake = withStudent(fakeWithMember());
    const response = await record(fake, { ...consentBody, noticeVersion: 'older' });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it.each([
    ['without the abroad tick', { ...consentBody, crossBorderAccepted: false }],
    ['without the service tick', { ...consentBody, servicePurposeAccepted: false }],
    ['from a guardian without a name', { ...consentBody, givenBy: 'guardian' }],
    ['from the student with a guardian name', { ...consentBody, guardianName: 'Synthetic' }],
  ])('refuses a consent %s', async (_case, body) => {
    const fake = withStudent(fakeWithMember());
    expect((await record(fake, body)).json()).toMatchObject({ error: { code: 'invalid_input' } });
  });
});

// ---------- Portal side ----------

const STUDENT: StudentActor = {
  kind: 'student',
  portalAccountId: ACCOUNT,
  studentId: RECORD,
  orgId: ORG,
};

function fakeAuth(): PortalAuth & Record<string, ReturnType<typeof vi.fn>> {
  return {
    startInvite: vi
      .fn()
      .mockResolvedValue({ maskedEmail: 'n•••@synthetic.invalid', expiresAt: NOW }),
    verifyInvite: vi
      .fn()
      .mockResolvedValue({ token: `${ORG}.${ACCOUNT}.${'s'.repeat(43)}`, expiresAt: NOW }),
    startSignIn: vi.fn().mockResolvedValue(undefined),
    verifySignIn: vi
      .fn()
      .mockResolvedValue({ token: `${ORG}.${ACCOUNT}.${'t'.repeat(43)}`, expiresAt: NOW }),
    signOut: vi.fn().mockResolvedValue(undefined),
  };
}

async function portalApp(
  student: StudentActor | null,
  fake = flexibleFakeDatabase(),
  auth = fakeAuth(),
  // Null for a portal origin that is not configured: undefined would take the default.
  portalOrigin: string | null = PORTAL_ORIGIN,
) {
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
    routes: studentPortalRoutes({
      clock: () => NOW,
      // The sign-in and consent routes tested here use none of these.
      storage: createFakeStorage().storage,
      packs: { countries: new Map(), corridors: new Map() },
      fieldKey: FIELD_KEY,
      portalOrigin: portalOrigin ?? undefined,
      routes: createPortalRoutes({
        resolvePortalSession: () => Promise.resolve(student),
        secureCookies: false,
      }),
      auth,
    }),
  });
  const send = (
    method: 'GET' | 'POST' | 'PUT' | 'PATCH',
    url: string,
    body?: Record<string, unknown>,
  ) =>
    app.inject({
      method,
      url: `/api${url}`,
      headers: { origin: PORTAL_ORIGIN },
      ...(body ? { payload: body } : {}),
    });
  return { send, fake, auth };
}

describe('portal routes need a portal session', () => {
  it.each([
    ['GET', '/portal/me'],
    ['POST', '/portal/consent'],
    ['POST', '/portal/consent/withdraw'],
    ['POST', '/portal/consent/ai-reading'],
  ] as const)('%s %s answers unauthenticated with none', async (method, url) => {
    const { send, fake } = await portalApp(null);
    const response = await send(method, url, method === 'POST' ? consentBody : undefined);
    expect(response.statusCode).toBe(401);
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });
});

describe('a student whose organisation is suspended', () => {
  const ITEM_ID = '222222222222222222222222';
  const DOCUMENT_ID = '333333333333333333333333';
  const AGREEMENT_ID = '444444444444444444444444';

  async function suspendedPortal() {
    const fake = flexibleFakeDatabase();
    fake.directory.organisation.findUnique?.mockResolvedValue({ status: 'suspended' });
    return portalApp(STUDENT, fake);
  }

  it.each([
    ['PUT', '/portal/profile'],
    ['POST', `/portal/documents/${ITEM_ID}/uploads`],
    ['POST', `/portal/documents/uploads/${DOCUMENT_ID}/complete`],
    ['POST', `/portal/agreement/${AGREEMENT_ID}/sign`],
    ['POST', '/portal/messages'],
  ] as const)('%s %s answers organisation_suspended and writes nothing', async (method, url) => {
    const { send, fake } = await suspendedPortal();
    const response = await send(method, url, {});
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: 'organisation_suspended' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it.each([
    ['POST', '/portal/consent'],
    ['POST', '/portal/consent/ai-reading'],
    ['POST', '/portal/consent/withdraw'],
    ['POST', '/portal/privacy/requests'],
    ['POST', '/portal/complaints'],
    ['PATCH', '/portal/profile/language'],
  ] as const)('%s %s is still open', async (method, url) => {
    const { send } = await suspendedPortal();
    const response = await send(method, url, {});
    expect(response.json()).not.toMatchObject({ error: { code: 'organisation_suspended' } });
  });

  it.each(['/portal/documents', '/portal/payments', '/portal/privacy', '/portal/privacy/export'])(
    'GET %s is still open',
    async (url) => {
      const { send } = await suspendedPortal();
      const response = await send('GET', url);
      expect(response.json()).not.toMatchObject({ error: { code: 'organisation_suspended' } });
    },
  );
});

describe('GET /portal/me', () => {
  it('reads the student from the session and sends only the greeting fields', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.student?.findUnique?.mockResolvedValue({
      fullName: SYNTHETIC.studentName,
      preferredLanguage: 'en',
      stage: 'onboarding',
      phone: SYNTHETIC.phone,
    });
    fake.directory.organisation.findUnique?.mockResolvedValue({ name: 'Synthetic Consultancy' });
    const { send } = await portalApp(STUDENT, fake);
    const response = await send('GET', '/portal/me');
    expect(response.json()).toEqual({
      firstName: 'Synthetic',
      preferredLanguage: 'en',
      organisationName: 'Synthetic Consultancy',
      signInUrl: `${PORTAL_ORIGIN}/sign-in/${ORG}`,
      stage: 'onboarding',
      consent: {
        current: false,
        noticeVersion: null,
        aiReadingAccepted: false,
        currentNoticeVersion: CONSENT_NOTICE.version,
      },
    });
    expect(fake.tenant.student?.findUnique?.mock.calls[0]?.[0]).toMatchObject({
      where: { id: RECORD },
    });
    expect(response.body).not.toContain(SYNTHETIC.phone);
  });

  it('gives only the sign-in path when no portal origin is configured', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.student?.findUnique?.mockResolvedValue({
      fullName: SYNTHETIC.studentName,
      preferredLanguage: 'en',
      stage: 'onboarding',
    });
    const { send } = await portalApp(STUDENT, fake, fakeAuth(), null);
    const response = await send('GET', '/portal/me');
    expect(response.json()).toMatchObject({ signInUrl: `/sign-in/${ORG}` });
  });
});

describe('POST /portal/consent', () => {
  it('records the student’s consent for their own record and audits it as the student', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.student?.findUnique?.mockResolvedValue(sealedBirthRow(null));
    fake.tenant.consentRecord?.create?.mockResolvedValue({ id: CONSENT_ID });
    const { send } = await portalApp(STUDENT, fake);
    const response = await send('POST', '/portal/consent', {
      ...consentBody,
      aiReadingAccepted: true,
    });
    expect(response.json()).toEqual({ studentId: RECORD, consentId: CONSENT_ID });
    expect(fake.tenant.consentRecord?.create?.mock.calls[0]?.[0]).toMatchObject({
      data: {
        studentId: RECORD,
        channel: 'portal',
        portalAccountId: ACCOUNT,
        aiReadingAccepted: true,
      },
    });
    expect(fake.tenant.auditEvent?.create?.mock.calls[0]?.[0]).toMatchObject({
      data: {
        action: 'consent.give',
        actorKind: 'student',
        actorUserId: ACCOUNT,
        resourceId: RECORD,
      },
    });
  });

  it('refuses a studentId in the body', async () => {
    const { send } = await portalApp(STUDENT);
    const response = await send('POST', '/portal/consent', {
      ...consentBody,
      studentId: 'SYNTHETIC-S',
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain('SYNTHETIC-S');
  });

  it('refuses a stale notice version', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.student?.findUnique?.mockResolvedValue(sealedBirthRow(null));
    const { send } = await portalApp(STUDENT, fake);
    const response = await send('POST', '/portal/consent', {
      ...consentBody,
      noticeVersion: 'older',
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('refuses the student’s own consent at 17 years and 364 days, without the date', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.student?.findUnique?.mockResolvedValue(sealedBirthRow(UNDER_18_DOB));
    const { send } = await portalApp(STUDENT, fake);
    const response = await send('POST', '/portal/consent', consentBody);
    expect(response.json()).toMatchObject({
      error: { code: 'invalid_input', issues: [{ path: 'body.givenBy' }] },
    });
    expect(response.body).not.toContain(UNDER_18_DOB);
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('records the student’s own consent on their 18th birthday', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.student?.findUnique?.mockResolvedValue(sealedBirthRow(EXACTLY_18_DOB));
    fake.tenant.consentRecord?.create?.mockResolvedValue({ id: CONSENT_ID });
    const { send } = await portalApp(STUDENT, fake);
    const response = await send('POST', '/portal/consent', consentBody);
    expect(response.json()).toEqual({ studentId: RECORD, consentId: CONSENT_ID });
  });

  it('records a guardian’s consent for a student under 18', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.student?.findUnique?.mockResolvedValue(sealedBirthRow(UNDER_18_DOB));
    fake.tenant.consentRecord?.create?.mockResolvedValue({ id: CONSENT_ID });
    const { send } = await portalApp(STUDENT, fake);
    const response = await send('POST', '/portal/consent', {
      ...consentBody,
      givenBy: 'guardian',
      guardianName: SYNTHETIC.studentName,
    });
    expect(response.json()).toEqual({ studentId: RECORD, consentId: CONSENT_ID });
  });
});

const currentConsent = {
  id: CONSENT_ID,
  noticeVersion: CONSENT_NOTICE.version,
  servicePurposeAccepted: true,
  crossBorderAccepted: true,
  aiReadingAccepted: true,
  givenBy: 'student',
  guardianName: null,
  channel: 'portal',
  acceptedAt: NOW,
  withdrawnAt: null,
};

describe('POST /portal/consent/ai-reading', () => {
  const NEW_CONSENT = '333333333333333333333333';

  it('records a new consent with only the AI choice changed, and audits it', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.student?.findUnique?.mockResolvedValue(sealedBirthRow(null));
    fake.tenant.consentRecord?.findFirst?.mockResolvedValue(currentConsent);
    fake.tenant.consentRecord?.create?.mockResolvedValue({ id: NEW_CONSENT });
    const { send } = await portalApp(STUDENT, fake);
    const response = await send('POST', '/portal/consent/ai-reading', {
      aiReadingAccepted: false,
    });
    expect(response.json()).toEqual({ studentId: RECORD, consentId: NEW_CONSENT });
    expect(fake.tenant.consentRecord?.create?.mock.calls[0]?.[0]).toMatchObject({
      data: {
        studentId: RECORD,
        noticeVersion: CONSENT_NOTICE.version,
        aiReadingAccepted: false,
        givenBy: 'student',
        channel: 'portal',
        portalAccountId: ACCOUNT,
      },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['consent.ai_change']);
  });

  it('refuses without a current consent', async () => {
    const fake = flexibleFakeDatabase();
    fake.tenant.student?.findUnique?.mockResolvedValue(sealedBirthRow(null));
    const { send } = await portalApp(STUDENT, fake);
    const response = await send('POST', '/portal/consent/ai-reading', {
      aiReadingAccepted: true,
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it.each([
    ['a non-boolean choice', { aiReadingAccepted: 'SYNTHETIC-YES' }],
    ['another field', { aiReadingAccepted: true, givenBy: 'SYNTHETIC-YES' }],
  ])('refuses %s without echoing it', async (_case, body) => {
    const { send, fake } = await portalApp(STUDENT);
    const response = await send('POST', '/portal/consent/ai-reading', body);
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain('SYNTHETIC-YES');
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });
});

describe('POST /portal/consent/withdraw', () => {
  const COUNSELLOR = '444444444444444444444444';

  function withdrawable(counsellorMemberId: string | null = COUNSELLOR) {
    const fake = flexibleFakeDatabase();
    fake.tenant.student?.findUnique?.mockResolvedValue({
      id: RECORD,
      branchId: BRANCH,
      counsellorMemberId,
    });
    fake.tenant.membership?.findUnique?.mockResolvedValue({ id: COUNSELLOR, status: 'active' });
    fake.tenant.consentRecord?.findFirst?.mockResolvedValue(currentConsent);
    fake.tenant.consentRecord?.updateMany?.mockResolvedValue({ count: 1 });
    return fake;
  }

  it('withdraws the current consent and audits', async () => {
    const { send, fake } = await portalApp(STUDENT, withdrawable());
    const response = await send('POST', '/portal/consent/withdraw');
    expect(response.json()).toEqual({ studentId: RECORD, consentId: CONSENT_ID });
    expect(auditActionsOf(fake.tenant)).toEqual(['consent.withdraw']);
  });

  it('gives the counsellor one open review task with a fixed title', async () => {
    const { send, fake } = await portalApp(STUDENT, withdrawable());
    await send('POST', '/portal/consent/withdraw');
    expect(fake.tenant.task?.create?.mock.calls).toHaveLength(1);
    expect(fake.tenant.task?.create?.mock.calls[0]?.[0]).toMatchObject({
      data: {
        orgId: ORG,
        title: CONSENT_WITHDRAWN_TASK_TITLE,
        state: 'open',
        assigneeMemberId: COUNSELLOR,
        studentId: RECORD,
        branchId: BRANCH,
      },
    });
  });

  it('keeps one open review task rather than adding another', async () => {
    const fake = withdrawable();
    fake.tenant.task?.findFirst?.mockResolvedValue({ id: CONSENT_ID });
    const { send } = await portalApp(STUDENT, fake);
    await send('POST', '/portal/consent/withdraw');
    expect(fake.tenant.task?.create).not.toHaveBeenCalled();
  });

  it('makes no task for a student with no counsellor', async () => {
    const { send, fake } = await portalApp(STUDENT, withdrawable(null));
    const response = await send('POST', '/portal/consent/withdraw');
    expect(response.json()).toEqual({ studentId: RECORD, consentId: CONSENT_ID });
    expect(fake.tenant.task?.create).not.toHaveBeenCalled();
  });

  it('refuses when no consent stands', async () => {
    const fake = withdrawable();
    fake.tenant.consentRecord?.findFirst?.mockResolvedValue(null);
    const { send } = await portalApp(STUDENT, fake);
    const response = await send('POST', '/portal/consent/withdraw');
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });
});

describe('portal sign-in steps', () => {
  it('sets the portal cookie, and nothing in the body, when a code is accepted', async () => {
    const { send } = await portalApp(null);
    const response = await send('POST', '/portal/auth/invite/verify', {
      token: `${ORG}.${ACCOUNT}.${'s'.repeat(43)}`,
      code: '123456',
    });
    expect(response.json()).toEqual({ next: 'home' });
    const cookie = response.cookies.find((candidate) => candidate.name === PORTAL_COOKIE_NAME);
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/' });
  });

  it('answers sign-in start the same way, whatever the email', async () => {
    const { send, auth } = await portalApp(null);
    const response = await send('POST', '/portal/auth/sign-in/start', {
      organisationId: ORG,
      email: SYNTHETIC.email,
    });
    expect(response.json()).toEqual({ next: 'enter_code' });
    expect(auth.startSignIn).toHaveBeenCalledWith(
      { organisationId: ORG, email: SYNTHETIC.email },
      expect.any(String),
    );
  });

  it.each([
    ['/portal/auth/invite/verify', { token: 'x', code: '12345' }],
    ['/portal/auth/sign-in/start', { organisationId: 'SYNTHETIC-ORG', email: SYNTHETIC.email }],
    [
      '/portal/auth/sign-in/verify',
      { organisationId: ORG, email: SYNTHETIC.email, code: 'SYNTH1' },
    ],
  ])('rejects invalid input on %s without echoing it', async (url, body) => {
    const { send } = await portalApp(null);
    const response = await send('POST', url, body);
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    expect(response.body).not.toContain(SYNTHETIC.email);
    expect(response.body).not.toContain('SYNTH');
  });

  it('serves the consent notice without a session', async () => {
    const { send } = await portalApp(null);
    const response = await send('GET', '/portal/consent/notice');
    expect(response.json()).toMatchObject({ version: CONSENT_NOTICE.version, language: 'en' });
  });

  it('clears the cookie on sign-out', async () => {
    const { send, auth } = await portalApp(null);
    const response = await send('POST', '/portal/auth/sign-out');
    expect(response.json()).toEqual({ next: 'sign_in' });
    expect(auth.signOut).toHaveBeenCalled();
    const cookie = response.cookies.find((candidate) => candidate.name === PORTAL_COOKIE_NAME);
    expect(cookie?.value).toBe('');
  });
});
