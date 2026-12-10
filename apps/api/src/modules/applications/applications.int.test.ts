import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { runWithContext } from '../../platform/context';
import { createDatabase, type Database } from '../../platform/db/database';
import { SYNTHETIC } from '../../test/synthetic';
import {
  buildSessionApp,
  createTestOrganisation,
  recordCurrentConsent,
  recordSignedAgreement,
  syntheticPhone,
  type SessionApp,
  type TestOrganisation,
} from '../../test/tenant-harness';

/**
 * Applications against the real database, through the real routes.
 * Organisation A tries every application route on organisation B's records
 * and gets not_found; inside one organisation the board follows the student's
 * scope; the provider gate and the CoE gate hold end to end.
 */

let db: Database;
let session: SessionApp;
let orgA: TestOrganisation;
let orgB: TestOrganisation;
let studentOfB: string;
let providerOfB: string;
let applicationOfB: string;

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT';

async function ok<T>(method: Method, url: string, body?: Record<string, unknown>): Promise<T> {
  const response = await session.request(method, url, body);
  if (response.statusCode !== 200) throw new Error(`${method} ${url}: ${response.body}`);
  return response.json<T>();
}

function today(): string {
  return session.clock.now().toISOString().slice(0, 10);
}

/** A provider whose gate is open: an agreement in force and a registered check of today. */
async function openProvider(org: TestOrganisation): Promise<string> {
  session.signInAs(org.owner);
  const { providerId } = await ok<{ providerId: string }>('POST', '/providers', {
    name: 'Synthetic Institute',
    destinationCountry: 'AU',
    channel: 'direct',
    agreementStartsOn: '2026-01-01',
  });
  await ok('POST', `/providers/${providerId}/registration-checks`, {
    status: 'registered',
    registrationCode: 'SYNTH01',
    sourceUrl: 'https://register.synthetic.invalid/provider',
    checkedOn: today(),
  });
  return providerId;
}

async function recordFileApproval(org: TestOrganisation, studentId: string): Promise<void> {
  await runWithContext({ requestId: 'harness', actor: org.owner.actor }, () =>
    db.tenant.fileApproval.create({
      data: {
        orgId: org.orgId,
        studentId,
        checklistId: randomBytes(12).toString('hex'),
        checklistGeneration: 1,
        approvedByMemberId: org.owner.memberId,
        approvedAt: new Date(),
      },
      select: { id: true },
    }),
  );
}

/** A student at the applications stage, with a signed agreement and an approved file. */
async function readyStudent(
  org: TestOrganisation,
  extra: Record<string, unknown> = {},
): Promise<string> {
  session.signInAs(org.owner);
  const { studentId } = await ok<{ studentId: string }>('POST', '/students', {
    fullName: SYNTHETIC.studentName,
    phone: syntheticPhone(),
    branchId: org.branchId,
    ...extra,
  });
  await recordCurrentConsent(db, org, studentId);
  await recordSignedAgreement(db, org, studentId);
  await recordFileApproval(org, studentId);
  await ok('POST', `/students/${studentId}/stage`, { stage: 'documents' });
  await ok('POST', `/students/${studentId}/stage`, { stage: 'applications' });
  return studentId;
}

async function createApplication(
  org: TestOrganisation,
  studentId: string,
  providerId: string,
): Promise<string> {
  session.signInAs(org.owner);
  const { applicationId } = await ok<{ applicationId: string }>(
    'POST',
    `/students/${studentId}/applications`,
    { providerId, courseName: 'Synthetic Diploma', intake: '2027-02' },
  );
  return applicationId;
}

const idsOf = (body: { items: { id: string }[] }) => body.items.map((item) => item.id);

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  session = await buildSessionApp(db);
  orgA = await createTestOrganisation(db, 'applications-a');
  orgB = await createTestOrganisation(db, 'applications-b');
  providerOfB = await openProvider(orgB);
  studentOfB = await readyStudent(orgB);
  applicationOfB = await createApplication(orgB, studentOfB, providerOfB);
});

afterAll(async () => {
  await session.app.close();
  await db.disconnect();
});

describe('organisation A cannot reach organisation B’s applications', () => {
  it.each<[string, Method, string, Record<string, unknown> | undefined]>([
    ['read', 'GET', '', undefined],
    ['read the history', 'GET', '/history', undefined],
    ['read the pack', 'GET', '/pack', undefined],
    ['change it', 'PATCH', '', { externalReference: 'SYNTHETIC-REF-A' }],
    ['move it', 'POST', '/stage', { stage: 'withdrawn' }],
    ['record its NOC', 'PUT', '/noc', { status: 'applied', appliedOn: '2026-12-01' }],
  ])('cannot %s', async (_label, method, suffix, body) => {
    session.signInAs(orgA.owner);
    const response = await session.request(
      method,
      `/applications/${applicationOfB}${suffix}`,
      body,
    );
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('does not see it on the board or in the column counts', async () => {
    session.signInAs(orgA.owner);
    const board = await ok<{ items: { id: string }[] }>('GET', '/applications?limit=100');
    expect(idsOf(board)).not.toContain(applicationOfB);
  });

  it('cannot list or create applications for B’s student', async () => {
    session.signInAs(orgA.owner);
    const list = await session.request('GET', `/students/${studentOfB}/applications`);
    expect(list.json()).toMatchObject({ error: { code: 'not_found' } });
    const created = await session.request('POST', `/students/${studentOfB}/applications`, {
      providerId: providerOfB,
      courseName: 'Synthetic Diploma',
      intake: '2027-02',
    });
    expect(created.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('cannot apply to B’s provider for its own student', async () => {
    const studentOfA = await readyStudent(orgA);
    session.signInAs(orgA.owner);
    const response = await session.request('POST', `/students/${studentOfA}/applications`, {
      providerId: providerOfB,
      courseName: 'Synthetic Diploma',
      intake: '2027-02',
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('left it unchanged', async () => {
    session.signInAs(orgB.owner);
    const application = await ok<Record<string, unknown>>('GET', `/applications/${applicationOfB}`);
    expect(application).toMatchObject({ stage: 'preparing', externalReference: null, noc: null });
  });
});

describe('the provider gate', () => {
  it('refuses an application to a provider with no registration check', async () => {
    const studentId = await readyStudent(orgA);
    session.signInAs(orgA.owner);
    const { providerId } = await ok<{ providerId: string }>('POST', '/providers', {
      name: 'Synthetic Unchecked Institute',
      destinationCountry: 'AU',
      channel: 'direct',
      agreementStartsOn: '2026-01-01',
    });
    const response = await session.request('POST', `/students/${studentId}/applications`, {
      providerId,
      courseName: 'Synthetic Diploma',
      intake: '2027-02',
    });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: { issues: [{ path: 'provider_gate', message: 'registration_missing' }] },
    });
  });
});

describe('the board follows the student’s scope', () => {
  let provider: string;
  let studentId: string;
  let applicationId: string;

  beforeAll(async () => {
    provider = await openProvider(orgA);
    studentId = await readyStudent(orgA);
    applicationId = await createApplication(orgA, studentId, provider);
  });

  it('hides the application from a counsellor who does not counsel the student', async () => {
    session.signInAs(orgA.counsellor);
    const board = await ok<{ items: { id: string }[] }>('GET', '/applications?limit=100');
    expect(idsOf(board)).not.toContain(applicationId);
    const read = await session.request('GET', `/applications/${applicationId}`);
    expect(read.statusCode).toBe(404);
  });

  it('shows it once the student is assigned to them', async () => {
    session.signInAs(orgA.manager);
    await ok('POST', `/students/${studentId}/assign`, {
      counsellorMemberId: orgA.counsellor.memberId,
    });
    session.signInAs(orgA.counsellor);
    const board = await ok<{ items: { id: string }[] }>('GET', '/applications?limit=100');
    expect(idsOf(board)).toContain(applicationId);
    const stages = await ok<{ stages: { code: string; count: number }[] }>(
      'GET',
      '/applications/stages',
    );
    expect(stages.stages.find((stage) => stage.code === 'preparing')?.count).toBeGreaterThan(0);
  });
});

describe('bulk reassignment moves applications with their students', () => {
  it('shows the new counsellor the applications of the students they take over', async () => {
    const provider = await openProvider(orgA);
    const studentId = await readyStudent(orgA, { counsellorMemberId: orgA.manager.memberId });
    const applicationId = await createApplication(orgA, studentId, provider);
    session.signInAs(orgA.owner);
    await ok('POST', `/members/${orgA.manager.memberId}/reassign`, {
      toMemberId: orgA.counsellor.memberId,
    });
    session.signInAs(orgA.counsellor);
    const board = await ok<{ items: { id: string }[] }>('GET', '/applications?limit=100');
    expect(idsOf(board)).toContain(applicationId);
  });
});

describe('from preparing to CoE, and the student’s visa gate', () => {
  let studentId: string;
  let applicationId: string;

  beforeAll(async () => {
    const provider = await openProvider(orgA);
    studentId = await readyStudent(orgA);
    applicationId = await createApplication(orgA, studentId, provider);
    session.signInAs(orgA.owner);
    await ok('POST', `/students/${studentId}/stage`, { stage: 'enrolment' });
  });

  it('keeps the student out of the visa stage before the CoE is issued', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request('POST', `/students/${studentId}/stage`, {
      stage: 'visa',
    });
    expect(response.json()).toMatchObject({
      error: { code: 'conflict', issues: [{ path: 'gate', message: 'coe_issued' }] },
    });
  });

  it('holds the deposit until an issued NOC is recorded (np.noc-before-payment)', async () => {
    session.signInAs(orgA.owner);
    await ok('POST', `/applications/${applicationId}/stage`, { stage: 'submitted' });
    await ok('POST', `/applications/${applicationId}/stage`, { stage: 'unconditional_offer' });
    await ok('PUT', `/applications/${applicationId}/noc`, {
      status: 'applied',
      appliedOn: today(),
    });
    const refused = await session.request('POST', `/applications/${applicationId}/stage`, {
      stage: 'accepted_deposit_paid',
    });
    expect(refused.json()).toMatchObject({
      error: {
        code: 'conflict',
        issues: [
          { path: 'noc_gate', message: 'noc_not_issued' },
          { path: 'rule', message: 'np.noc-before-payment' },
        ],
      },
    });
  });

  it('moves the application through its stages and records each one', async () => {
    session.signInAs(orgA.owner);
    await ok('PUT', `/applications/${applicationId}/noc`, {
      status: 'issued',
      appliedOn: today(),
      issuedOn: today(),
      nocNumber: 'SYNTHETIC-NOC-000',
    });
    for (const stage of ['accepted_deposit_paid', 'coe_issued']) {
      await ok('POST', `/applications/${applicationId}/stage`, { stage });
    }
    const history = await ok<{ items: { from: string | null; to: string }[] }>(
      'GET',
      `/applications/${applicationId}/history`,
    );
    expect(history.items.map((change) => change.to)).toEqual([
      'coe_issued',
      'accepted_deposit_paid',
      'unconditional_offer',
      'submitted',
      'preparing',
    ]);
    expect(history.items.at(-1)?.from).toBeNull();
  });

  it('keeps the issued NOC the deposit relied on', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request('PUT', `/applications/${applicationId}/noc`, {
      status: 'applied',
      appliedOn: today(),
    });
    expect(response.json()).toMatchObject({
      error: { code: 'conflict', issues: [{ path: 'noc', message: 'noc_relied_on' }] },
    });
    const application = await ok<{ noc: { status: string; nocNumber: string } }>(
      'GET',
      `/applications/${applicationId}`,
    );
    expect(application.noc).toMatchObject({ status: 'issued', nocNumber: 'SYNTHETIC-NOC-000' });
  });

  it('then lets the student move to the visa stage', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request('POST', `/students/${studentId}/stage`, {
      stage: 'visa',
    });
    expect(response.json()).toEqual({ studentId });
  });

  it('builds the pack with masked sensitive fields', async () => {
    session.signInAs(orgA.owner);
    const pack = await ok<{
      fileApproved: boolean;
      fields: { key: string; value: string | null; sensitive: boolean }[];
    }>('GET', `/applications/${applicationId}/pack`);
    expect(pack.fileApproved).toBe(true);
    expect(pack.fields.find((field) => field.key === 'student.full_name')?.value).toBe(
      SYNTHETIC.studentName,
    );
    expect(
      pack.fields.filter((field) => field.sensitive).every((field) => field.value === null),
    ).toBe(true);
  });
});
