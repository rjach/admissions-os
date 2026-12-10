import type { FastifyInstance } from 'fastify';
import { unzipSync, strFromU8 } from 'fflate';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { runWithContext } from '../../platform/context';
import { AppError } from '../../platform/errors';
import { systemActor } from '../../platform/jobs';
import { createDatabase, type Database } from '../../platform/db/database';
import {
  adminPost,
  buildAdminApp,
  FROM_ADMIN,
  signedInAdmin,
  tenantBody,
} from '../../test/admin-harness';
import { acceptAndEnrol, FROM_WEB_APP, get, TestClock } from '../../test/auth-harness';
import { SYNTHETIC } from '../../test/synthetic';
import {
  buildSessionApp,
  createTestOrganisation,
  syntheticPhone,
  type SessionApp,
  type TestOrganisation,
} from '../../test/tenant-harness';

/**
 * Organisation export and deletion requests on a real MongoDB
 * (docs/08-security-soc2.md, "Organisation export"): the owner asks, the job
 * builds the zip from this organisation only, the link is audited, the file
 * goes after 7 days; a deletion request waits 30 days, shows in the admin
 * portal and can be withdrawn.
 */

let db: Database;
let session: SessionApp;
let orgA: TestOrganisation;
let orgB: TestOrganisation;
let studentOfA: string;
let studentOfB: string;

const DAY_MS = 86_400_000;
const LABEL_A = `org-data-a-${Date.now().toString()}`;
const LABEL_B = `org-data-b-${Date.now().toString()}`;

async function addStudent(org: TestOrganisation, fullName: string): Promise<string> {
  session.signInAs(org.owner);
  const created = await session.request('POST', '/students', {
    fullName,
    phone: syntheticPhone(),
    branchId: org.branchId,
  });
  expect(created.statusCode, created.body).toBe(200);
  return created.json<{ studentId: string }>().studentId;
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

async function requestExport(org: TestOrganisation): Promise<string> {
  session.signInAs(org.owner);
  const response = await session.request('POST', '/organisation-data-requests/export');
  expect(response.statusCode, response.body).toBe(200);
  return response.json<{ requestId: string }>().requestId;
}

/** The zip the job stored for this request, unpacked. */
function archiveOf(org: TestOrganisation, requestId: string): Record<string, string> {
  const bytes = session.storage.exports.get(`org/${org.orgId}/exports/${requestId}`);
  if (!bytes) throw new Error(`No export stored for request ${requestId}`);
  return Object.fromEntries(
    Object.entries(unzipSync(new Uint8Array(bytes))).map(([name, data]) => [name, strFromU8(data)]),
  );
}

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  session = await buildSessionApp(db);
  orgA = await createTestOrganisation(db, LABEL_A);
  orgB = await createTestOrganisation(db, LABEL_B);
  studentOfA = await addStudent(orgA, SYNTHETIC.studentName);
  studentOfB = await addStudent(orgB, 'Synthetic Student One');
});

afterAll(async () => {
  await session.app.close();
  await db.disconnect();
});

describe('a full export', () => {
  let requestOfA: string;

  beforeAll(async () => {
    requestOfA = await requestExport(orgA);
    await session.runJobs(orgA.orgId);
  });

  it('is ready after the job runs, with its size and a 7-day expiry', async () => {
    session.signInAs(orgA.owner);
    const list = await session.request('GET', '/organisation-data-requests');
    const item = list
      .json<{ items: { id: string; status: string; exportFile: { bytes: number } | null }[] }>()
      .items.find((candidate) => candidate.id === requestOfA);
    expect(item?.status).toBe('ready');
    expect(item?.exportFile?.bytes).toBeGreaterThan(0);
    expect(session.jobFaults).toEqual([]);
  });

  it('holds this organisation’s student and a manifest of what was left out', () => {
    const archive = archiveOf(orgA, requestOfA);
    expect(archive['records/Student.json']).toContain(studentOfA);
    const manifest = JSON.parse(archive['manifest.json'] ?? '{}') as Record<string, unknown>;
    expect(manifest).toMatchObject({ organisationId: orgA.orgId, records: { Student: 1 } });
    expect(Object.keys(manifest)).toEqual(
      expect.arrayContaining(['excludedRecordTypes', 'excludedFields']),
    );
  });

  it('gives a link for at most 300 seconds and audits every download', async () => {
    session.signInAs(orgA.owner);
    const first = await session.request(
      'POST',
      `/organisation-data-requests/${requestOfA}/download`,
    );
    expect(first.json()).toMatchObject({ requestId: requestOfA, expiresInSeconds: 300 });
    await session.request('POST', `/organisation-data-requests/${requestOfA}/download`);
    expect(await auditActions(orgA, requestOfA)).toEqual([
      'organisation.export_request',
      'organisation.export_ready',
      'organisation.export_download',
      'organisation.export_download',
    ]);
  });

  it('cannot be downloaded or listed by another organisation', async () => {
    session.signInAs(orgB.owner);
    const download = await session.request(
      'POST',
      `/organisation-data-requests/${requestOfA}/download`,
    );
    expect(download.json()).toMatchObject({ error: { code: 'not_found' } });
    const list = await session.request('GET', '/organisation-data-requests');
    expect(list.body).not.toContain(requestOfA);
  });

  it('is refused to a counsellor', async () => {
    session.signInAs(orgA.counsellor);
    const response = await session.request(
      'POST',
      `/organisation-data-requests/${requestOfA}/download`,
    );
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });
});

describe('organisation B’s export', () => {
  it('has none of organisation A’s rows', async () => {
    const requestOfB = await requestExport(orgB);
    await session.runJobs(orgB.orgId);
    const archive = archiveOf(orgB, requestOfB);
    const everything = Object.values(archive).join('\n');
    expect(archive['records/Student.json']).toContain(studentOfB);
    expect(everything).not.toContain(orgA.orgId);
    expect(everything).not.toContain(studentOfA);
    expect(everything).not.toContain(SYNTHETIC.studentName);
    expect(everything).not.toContain(orgA.owner.memberId);
  });
});

describe('the export file', () => {
  it('is deleted 7 days after it is ready, and the request completed', async () => {
    const organisation = await createTestOrganisation(
      db,
      `org-data-expire-${Date.now().toString()}`,
    );
    const requestId = await requestExport(organisation);
    await session.runJobs(organisation.orgId);
    const key = `org/${organisation.orgId}/exports/${requestId}`;
    expect(session.storage.exports.has(key)).toBe(true);

    session.clock.advance(7 * DAY_MS + 60_000);
    await session.runJobs(organisation.orgId);

    expect(session.storage.exports.has(key)).toBe(false);
    session.signInAs(organisation.owner);
    const link = await session.request('POST', `/organisation-data-requests/${requestId}/download`);
    expect(link.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(await auditActions(organisation, requestId)).toContain('organisation.export_deleted');
  });
});

describe('an export that fails', () => {
  async function requestStatus(org: TestOrganisation, requestId: string) {
    session.signInAs(org.owner);
    const list = await session.request('GET', '/organisation-data-requests');
    return list
      .json<{ items: { id: string; status: string }[] }>()
      .items.find((item) => item.id === requestId)?.status;
  }

  it('is failed at once when storage is not set up, and a new export is accepted', async () => {
    const organisation = await createTestOrganisation(
      db,
      `org-data-unstored-${Date.now().toString()}`,
    );
    const storeExport = session.storage.storage.storeExport;
    session.storage.storage.storeExport = () =>
      Promise.reject(new AppError('storage_not_configured', 'File storage is not set up'));
    let requestId: string;
    try {
      requestId = await requestExport(organisation);
      await session.runJobs(organisation.orgId);
    } finally {
      session.storage.storage.storeExport = storeExport;
    }

    expect(await requestStatus(organisation, requestId)).toBe('failed');
    expect(await auditActions(organisation, requestId)).toContain('organisation.export_failed');
    await requestExport(organisation);
  });

  it('is failed when its worker died on the last attempt, and a new export is accepted', async () => {
    const organisation = await createTestOrganisation(
      db,
      `org-data-stuck-${Date.now().toString()}`,
    );
    const stuck = await requestExport(organisation);
    // A worker that died on its last attempt: the runner ends the job when the lease runs out.
    await runWithContext({ requestId: 'test', actor: systemActor(organisation.orgId) }, () =>
      db.tenant.job.updateMany({
        where: { resourceId: stuck, kind: 'organisation.export' },
        data: {
          status: 'running',
          attempts: 3,
          leaseOwner: 'dead-worker:lease',
          leaseExpiresAt: new Date(Date.now() - 1_000),
        },
      }),
    );
    await session.runJobs(organisation.orgId);

    const stored = await runWithContext(
      { requestId: 'test', actor: systemActor(organisation.orgId) },
      () =>
        db.tenant.organisationDataRequest.findUnique({
          where: { id: stuck },
          select: { status: true, failureCode: true },
        }),
    );
    expect(stored).toEqual({ status: 'failed', failureCode: 'lease_expired' });
    expect(await requestStatus(organisation, stuck)).toBe('failed');
    expect(await auditActions(organisation, stuck)).toContain('organisation.export_failed');
    await requestExport(organisation);
  });
});

describe('a suspended organisation', () => {
  async function setStatus(orgId: string, status: 'active' | 'suspended') {
    await db.global.organisation.update({
      where: { id: orgId },
      data: { status },
      select: { id: true },
    });
  }

  /** A WhatsApp send queued before the suspension, as the send route would leave it. */
  async function queueWhatsAppSend(orgId: string): Promise<string> {
    const job = await runWithContext({ requestId: 'test', actor: systemActor(orgId) }, () =>
      db.tenant.job.create({
        data: {
          orgId,
          kind: 'whatsapp.send',
          payload: { messageId: '0123456789abcdef01234567' },
          resourceType: 'message',
          resourceId: '0123456789abcdef01234567',
          maxAttempts: 2,
          runAfter: new Date(Date.now() - 1_000),
          requestId: 'test',
        },
        select: { id: true },
      }),
    );
    return job.id;
  }

  async function jobState(orgId: string, jobId: string) {
    return runWithContext({ requestId: 'test', actor: systemActor(orgId) }, () =>
      db.tenant.job.findFirst({
        where: { id: jobId },
        select: { status: true, attempts: true },
      }),
    );
  }

  it('gets its export built while suspended; a WhatsApp send waits for the restore', async () => {
    const organisation = await createTestOrganisation(
      db,
      `org-data-suspended-${Date.now().toString()}`,
    );
    const send = await queueWhatsAppSend(organisation.orgId);
    await setStatus(organisation.orgId, 'suspended');
    try {
      const requestId = await requestExport(organisation);
      await session.runJobs(organisation.orgId);

      expect(session.storage.exports.has(`org/${organisation.orgId}/exports/${requestId}`)).toBe(
        true,
      );
      expect(await auditActions(organisation, requestId)).toContain('organisation.export_ready');
      expect(await jobState(organisation.orgId, send)).toEqual({ status: 'queued', attempts: 0 });
    } finally {
      await setStatus(organisation.orgId, 'active');
    }

    await session.runJobs(organisation.orgId);
    expect((await jobState(organisation.orgId, send))?.attempts).toBeGreaterThan(0);
  });
});

describe('a deletion request', () => {
  let admin: FastifyInstance;
  let adminCookie: string;
  let deletionOfB: string;

  beforeAll(async () => {
    const clock = new TestClock();
    admin = await buildAdminApp(db, clock);
    adminCookie = (await signedInAdmin(admin, db, clock, ['support'])).cookie;
    session.signInAs(orgB.owner);
    const wrong = await session.request('POST', '/organisation-data-requests/deletion', {
      confirmOrganisationName: 'Synthetic someone else',
    });
    expect(wrong.json()).toMatchObject({ error: { code: 'invalid_input' } });
    const created = await session.request('POST', '/organisation-data-requests/deletion', {
      confirmOrganisationName: `Synthetic ${LABEL_B}`,
    });
    expect(created.statusCode, created.body).toBe(200);
    deletionOfB = created.json<{ requestId: string }>().requestId;
  });

  afterAll(async () => {
    await admin.close();
  });

  const adminList = (orgId: string) =>
    admin.inject({
      method: 'GET',
      url: `/api/admin/organisation-data-requests?organisationId=${orgId}&kind=deletion`,
      headers: { ...FROM_ADMIN, cookie: adminCookie },
    });

  it('deletes nothing and shows in the admin portal with its due date 30 days on', async () => {
    const response = await adminList(orgB.orgId);
    const item = response
      .json<{ items: { id: string; status: string; requestedAt: string; dueAt: string }[] }>()
      .items.find((candidate) => candidate.id === deletionOfB);
    expect(item).toMatchObject({
      status: 'requested',
      organisationName: `Synthetic ${LABEL_B}`,
      overdue: false,
    });
    const requested = new Date(item?.requestedAt ?? '').getTime();
    expect(new Date(item?.dueAt ?? '').getTime() - requested).toBe(30 * DAY_MS);
    session.signInAs(orgB.owner);
    const students = await session.request('GET', '/students');
    expect(students.body).toContain(studentOfB);
  });

  it('cannot be withdrawn by another organisation', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request(
      'POST',
      `/organisation-data-requests/${deletionOfB}/withdraw`,
    );
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('can be withdrawn by the owner while open, once', async () => {
    session.signInAs(orgB.owner);
    const withdrawn = await session.request(
      'POST',
      `/organisation-data-requests/${deletionOfB}/withdraw`,
    );
    expect(withdrawn.json()).toEqual({ requestId: deletionOfB });
    const again = await session.request(
      'POST',
      `/organisation-data-requests/${deletionOfB}/withdraw`,
    );
    expect(again.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(await auditActions(orgB, deletionOfB)).toEqual([
      'organisation.deletion_request',
      'organisation.deletion_withdraw',
    ]);
    const listed = await adminList(orgB.orgId);
    expect(listed.body).toContain('"status":"withdrawn"');
  });
});

describe('security settings', () => {
  it('refuse a new invite outside the allowed domains and keep each organisation’s own', async () => {
    session.signInAs(orgA.owner);
    const saved = await session.request('PUT', '/settings/security', {
      staffIdleTimeoutHours: 4,
      allowedEmailDomains: ['consultancy-a.synthetic.invalid'],
    });
    expect(saved.statusCode, saved.body).toBe(200);
    const invite = await session.request('POST', '/members/invite', {
      email: 'nobody@synthetic.invalid',
      name: 'Synthetic Invitee',
      role: 'counsellor',
      branchIds: [orgA.branchId],
    });
    expect(invite.json()).toMatchObject({ error: { code: 'email_domain_not_allowed' } });

    session.signInAs(orgB.owner);
    const settingsOfB = await session.request('GET', '/settings/security');
    expect(settingsOfB.json()).toMatchObject({
      staffIdleTimeoutHours: 12,
      allowedEmailDomains: [],
    });
  });
});

describe('the staff idle timeout, on the real session resolver', () => {
  const HOUR_MS = 3_600_000;
  let app: FastifyInstance;
  let clock: TestClock;
  let ownerCookie: string;

  beforeAll(async () => {
    clock = new TestClock();
    app = await buildAdminApp(db, clock);
    const platformOwner = await signedInAdmin(app, db, clock, ['platform_owner']);
    const created = await adminPost(
      app,
      '/admin/tenants',
      tenantBody(`idle-${Date.now().toString()}`),
      platformOwner.cookie,
    );
    expect(created.statusCode, created.body).toBe(200);
    const { inviteUrl } = created.json<{ inviteUrl: string }>();
    ownerCookie = (await acceptAndEnrol(app, clock, inviteUrl)).cookie;
  });

  afterAll(async () => {
    await app.close();
  });

  it('ends a session idle for longer than the owner’s 1 hour, under the 12-hour default', async () => {
    const saved = await app.inject({
      method: 'PUT',
      url: '/api/settings/security',
      headers: { ...FROM_WEB_APP, cookie: ownerCookie },
      payload: { staffIdleTimeoutHours: 1, allowedEmailDomains: [] },
    });
    expect(saved.statusCode, saved.body).toBe(200);

    clock.advance(HOUR_MS - 60_000);
    expect((await get(app, '/settings/security', ownerCookie)).statusCode).toBe(200);

    clock.advance(HOUR_MS + 60_000);
    const idle = await get(app, '/settings/security', ownerCookie);
    expect(idle.json()).toMatchObject({ error: { code: 'unauthenticated' } });
  });
});

describe('an export with sealed values', () => {
  const PASSPORT_A = 'SYNTHETIC-PASSPORT-AAA';
  const PASSPORT_B = 'SYNTHETIC-PASSPORT-BBB';

  async function studentWithPassport(org: TestOrganisation, passportNumber: string) {
    session.signInAs(org.owner);
    const created = await session.request('POST', '/students', {
      fullName: 'Synthetic Sealed Student',
      phone: syntheticPhone(),
      branchId: org.branchId,
      passportNumber,
      dateOfBirth: '2000-01-01',
    });
    expect(created.statusCode, created.body).toBe(200);
    return created.json<{ studentId: string }>().studentId;
  }

  async function organisationName(org: TestOrganisation): Promise<string> {
    const organisation = await db.global.organisation.findUniqueOrThrow({
      where: { id: org.orgId },
      select: { name: true },
    });
    return organisation.name;
  }

  it('opens only this organisation’s values, into the sealed folder, and audits the choice', async () => {
    const sealedA = await createTestOrganisation(db, `org-data-sealed-a-${Date.now().toString()}`);
    const sealedB = await createTestOrganisation(db, `org-data-sealed-b-${Date.now().toString()}`);
    await studentWithPassport(sealedA, PASSPORT_A);
    const studentB = await studentWithPassport(sealedB, PASSPORT_B);

    session.signInAs(sealedB.owner);
    const asked = await session.request('POST', '/organisation-data-requests/export', {
      includeSealedValues: true,
      confirmOrganisationName: await organisationName(sealedB),
    });
    expect(asked.statusCode, asked.body).toBe(200);
    const requestId = asked.json<{ requestId: string }>().requestId;
    await session.runJobs(sealedB.orgId);
    expect(session.jobFaults).toEqual([]);

    const archive = archiveOf(sealedB, requestId);
    expect(JSON.parse(archive['sealed/Student.json'] ?? '{}')).toEqual({
      [studentB]: { dateOfBirth: '2000-01-01', passportNumber: PASSPORT_B },
    });
    const everything = Object.values(archive).join('\n');
    expect(everything).not.toContain(PASSPORT_A);
    expect(everything).not.toContain(sealedA.orgId);
    expect(archive['records/Student.json']).not.toContain(PASSPORT_B);
    expect(await auditActions(sealedB, requestId)).toEqual([
      'organisation.export_sealed_values',
      'organisation.export_request',
      'organisation.export_ready',
    ]);
    const list = await session.request('GET', '/organisation-data-requests');
    expect(list.json()).toMatchObject({
      items: [{ id: requestId, includesSealedValues: true }],
    });
  });

  it('has no sealed folder by default', async () => {
    const plain = await createTestOrganisation(db, `org-data-plain-${Date.now().toString()}`);
    await studentWithPassport(plain, PASSPORT_A);
    const requestId = await requestExport(plain);
    await session.runJobs(plain.orgId);
    const archive = archiveOf(plain, requestId);
    expect(Object.keys(archive).some((name) => name.startsWith('sealed/'))).toBe(false);
    expect(Object.values(archive).join('\n')).not.toContain(PASSPORT_A);
  });

  it('refuses sealed values without the organisation’s name', async () => {
    const refused = await createTestOrganisation(db, `org-data-refused-${Date.now().toString()}`);
    session.signInAs(refused.owner);
    const response = await session.request('POST', '/organisation-data-requests/export', {
      includeSealedValues: true,
      confirmOrganisationName: 'Synthetic Wrong Name',
    });
    expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
  });
});
