import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { runWithContext } from '../../platform/context';
import { createDatabase, type Database } from '../../platform/db/database';
import { SYNTHETIC } from '../../test/synthetic';
import {
  buildSessionApp,
  createTestOrganisation,
  syntheticPhone,
  type SessionApp,
  type TestMember,
  type TestOrganisation,
} from '../../test/tenant-harness';

/**
 * The compliance hub against the real database, through the real routes.
 * Organisation A's owner tries every compliance route on organisation B's
 * records and gets not_found, and never sees them in a list. Compliance files
 * never reach a student document route. The daily run, rerun, creates no
 * duplicate renewal task and keeps one run pending.
 */

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

let db: Database;
let session: SessionApp;
let orgA: TestOrganisation;
let orgB: TestOrganisation;

interface OfB {
  licenceId: string;
  depositId: string;
  qualificationId: string;
  grievanceId: string;
  documentId: string;
  reportId: string;
  memberId: string;
  branchId: string;
}
let ofB: OfB;

async function send<T>(
  member: TestMember,
  method: Method,
  url: string,
  body?: Record<string, unknown>,
): Promise<T> {
  session.signInAs(member);
  const response = await session.request(method, url, body);
  if (response.statusCode !== 200) {
    throw new Error(`${method} ${url}: ${String(response.statusCode)} ${response.body}`);
  }
  return response.json<T>();
}

function today(): string {
  return session.clock.now().toISOString().slice(0, 10);
}

function daysFromToday(days: number): string {
  return new Date(session.clock.now().getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

async function recordLicence(org: TestOrganisation, expiresInDays = 365): Promise<string> {
  const { licenceId } = await send<{ licenceId: string }>(
    org.owner,
    'POST',
    `/compliance/branches/${org.branchId}/licences`,
    {
      number: `SYNTH-LICENCE-${randomBytes(3).toString('hex')}`,
      issuingBody: 'Synthetic issuing body',
      issuedOn: daysFromToday(-30),
      expiresOn: daysFromToday(expiresInDays),
    },
  );
  return licenceId;
}

/** Plays the browser and the worker for a compliance file: ticket, put, complete, check. */
async function uploadComplianceFile(
  org: TestOrganisation,
  subject: { purpose: string; subjectId: string },
): Promise<{ documentId: string; outcome: string }> {
  const ticket = await send<{ documentId: string; fields: Record<string, string> }>(
    org.owner,
    'POST',
    '/compliance/documents/upload-ticket',
    subject,
  );
  const storageKey = ticket.fields.public_id;
  if (!storageKey) throw new Error('ticket without a key');
  expect(storageKey.startsWith(`org/${org.orgId}/quarantine/`)).toBe(true);
  session.storage.put(storageKey);
  await send(org.owner, 'POST', `/compliance/documents/${ticket.documentId}/complete`);
  await session.runJobs(org.orgId);
  return send(org.owner, 'GET', `/compliance/documents/${ticket.documentId}/check`);
}

async function createStudent(org: TestOrganisation): Promise<string> {
  const { studentId } = await send<{ studentId: string }>(org.owner, 'POST', '/students', {
    fullName: SYNTHETIC.studentName,
    phone: syntheticPhone(),
    branchId: org.branchId,
  });
  return studentId;
}

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  session = await buildSessionApp(db);
  orgA = await createTestOrganisation(db, 'compliance-a');
  orgB = await createTestOrganisation(db, 'compliance-b');

  const licenceId = await recordLicence(orgB);
  const { depositId } = await send<{ depositId: string }>(
    orgB.owner,
    'POST',
    `/compliance/branches/${orgB.branchId}/deposits`,
    {
      form: 'cash_deposit',
      bank: 'Synthetic Bank',
      reference: 'SYNTH-DEP-000',
      amountMinor: 100_00,
      depositedOn: daysFromToday(-30),
    },
  );
  const { qualificationId } = await send<{ qualificationId: string }>(
    orgB.owner,
    'POST',
    `/compliance/staff/${orgB.counsellor.memberId}/qualifications`,
    { kind: 'degree', name: 'Synthetic degree', institution: 'Synthetic university', year: 2020 },
  );
  const { grievanceId } = await send<{ grievanceId: string }>(
    orgB.frontDesk,
    'POST',
    '/grievances',
    {
      receivedOn: today(),
      channel: 'phone',
      branchId: orgB.branchId,
      complainant: { name: 'Synthetic Complainant', contact: SYNTHETIC.phone },
      summary: 'Synthetic summary',
    },
  );
  const { documentId, outcome } = await uploadComplianceFile(orgB, {
    purpose: 'licence',
    subjectId: licenceId,
  });
  expect(outcome).toBe('clean');
  const { reportId } = await send<{ reportId: string }>(orgB.owner, 'POST', '/compliance/reports', {
    kind: 'quarterly',
    periodStart: daysFromToday(-90),
    periodEnd: today(),
    income: [],
  });
  ofB = {
    licenceId,
    depositId,
    qualificationId,
    grievanceId,
    documentId,
    reportId,
    memberId: orgB.counsellor.memberId,
    branchId: orgB.branchId,
  };
});

afterAll(async () => {
  await session.app.close();
  await db.disconnect();
});

describe('isolation between organisations', () => {
  const routes: [string, Method, (b: OfB) => string, ((b: OfB) => Record<string, unknown>)?][] = [
    ['read B’s licence history', 'GET', (b) => `/compliance/branches/${b.branchId}/licences`],
    [
      'record a licence at B’s office',
      'POST',
      (b) => `/compliance/branches/${b.branchId}/licences`,
      () => ({
        number: 'SYNTH-A',
        issuingBody: 'Synthetic',
        issuedOn: '2026-01-01',
        expiresOn: '2027-01-01',
      }),
    ],
    [
      'change B’s licence',
      'PATCH',
      (b) => `/compliance/licences/${b.licenceId}`,
      () => ({ number: 'SYNTH-A' }),
    ],
    ['read B’s deposit history', 'GET', (b) => `/compliance/branches/${b.branchId}/deposits`],
    [
      'record a deposit at B’s office',
      'POST',
      (b) => `/compliance/branches/${b.branchId}/deposits`,
      () => ({
        form: 'cash_deposit',
        bank: 'Synthetic',
        reference: 'SYNTH-A',
        amountMinor: 1,
        depositedOn: '2026-01-01',
      }),
    ],
    [
      'change B’s deposit',
      'PATCH',
      (b) => `/compliance/deposits/${b.depositId}`,
      () => ({ bank: 'SYNTH-A' }),
    ],
    [
      'add a qualification to B’s colleague',
      'POST',
      (b) => `/compliance/staff/${b.memberId}/qualifications`,
      () => ({ kind: 'degree', name: 'Synthetic', institution: 'Synthetic', year: 2020 }),
    ],
    [
      'change B’s qualification',
      'PUT',
      (b) => `/compliance/qualifications/${b.qualificationId}`,
      () => ({ kind: 'degree', name: 'Synthetic', institution: 'Synthetic', year: 2021 }),
    ],
    [
      'remove B’s qualification',
      'DELETE',
      (b) => `/compliance/qualifications/${b.qualificationId}`,
    ],
    [
      'record a grievance at B’s office',
      'POST',
      () => '/grievances',
      (b) => ({
        receivedOn: '2026-12-01',
        channel: 'phone',
        branchId: b.branchId,
        complainant: { name: 'Synthetic', contact: 'Synthetic' },
        summary: 'Synthetic',
      }),
    ],
    ['read B’s grievance', 'GET', (b) => `/grievances/${b.grievanceId}`],
    ['read B’s grievance steps', 'GET', (b) => `/grievances/${b.grievanceId}/steps`],
    [
      'add a note to B’s grievance',
      'POST',
      (b) => `/grievances/${b.grievanceId}/steps`,
      () => ({ text: 'Synthetic' }),
    ],
    [
      'assign B’s grievance',
      'POST',
      (b) => `/grievances/${b.grievanceId}/assign`,
      () => ({ memberId: orgA.counsellor.memberId }),
    ],
    [
      'change B’s grievance status',
      'POST',
      (b) => `/grievances/${b.grievanceId}/status`,
      () => ({ status: 'in_progress' }),
    ],
    [
      'resolve B’s grievance',
      'POST',
      (b) => `/grievances/${b.grievanceId}/resolve`,
      () => ({ resolution: 'Synthetic', resolvedOn: '2026-12-01' }),
    ],
    [
      'list B’s licence files',
      'GET',
      (b) => `/compliance/documents?purpose=licence&subjectId=${b.licenceId}`,
    ],
    [
      'upload a file to B’s licence',
      'POST',
      () => '/compliance/documents/upload-ticket',
      (b) => ({ purpose: 'licence', subjectId: b.licenceId }),
    ],
    ['complete B’s upload', 'POST', (b) => `/compliance/documents/${b.documentId}/complete`],
    ['read B’s upload check', 'GET', (b) => `/compliance/documents/${b.documentId}/check`],
    ['download B’s file', 'POST', (b) => `/compliance/documents/${b.documentId}/download-link`],
    ['read B’s report', 'GET', (b) => `/compliance/reports/${b.reportId}`],
    [
      'mark B’s report submitted',
      'POST',
      (b) => `/compliance/reports/${b.reportId}/submitted`,
      () => ({ submittedOn: '2026-12-01', submissionReference: 'SYNTH-A' }),
    ],
    ['export B’s report', 'POST', (b) => `/compliance/reports/${b.reportId}/export`],
  ];

  it.each(routes)('A cannot %s', async (_name, method, url, body) => {
    session.signInAs(orgA.owner);
    const response = await session.request(method, url(ofB), body?.(ofB));
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('A’s lists, board and register never show B’s records', async () => {
    const lists = await Promise.all([
      send<unknown>(orgA.owner, 'GET', '/compliance/branches'),
      send<unknown>(orgA.owner, 'GET', '/compliance/board'),
      send<unknown>(orgA.owner, 'GET', '/compliance/staff'),
      send<unknown>(orgA.owner, 'GET', '/grievances'),
      send<unknown>(orgA.owner, 'GET', '/compliance/reports'),
      send<unknown>(orgA.owner, 'GET', '/audit-events?limit=100'),
    ]);
    const text = JSON.stringify(lists);
    for (const id of Object.values(ofB)) expect(text).not.toContain(id);
  });

  it('A’s fee ledger and audit export hold none of B’s records', async () => {
    const ledger = await send<{ csv: string }>(
      orgA.owner,
      'POST',
      '/compliance/fee-ledger/export',
      {
        periodStart: daysFromToday(-30),
        periodEnd: today(),
      },
    );
    const audit = await send<{ csv: string }>(orgA.owner, 'POST', '/audit-events/export', {});
    for (const id of Object.values(ofB)) {
      expect(ledger.csv).not.toContain(id);
      expect(audit.csv).not.toContain(id);
    }
  });
});

describe('compliance files stay out of student document routes', () => {
  it.each([
    ['check', 'GET', 'check'],
    ['download', 'POST', 'download-link'],
    ['complete', 'POST', 'complete'],
    ['AI reading', 'GET', 'ai'],
  ] as const)(
    'a student route cannot reach a compliance file (%s)',
    async (_name, method, path) => {
      const studentOfB = await createStudent(orgB);
      session.signInAs(orgB.owner);
      const response = await session.request(
        method,
        `/students/${studentOfB}/documents/${ofB.documentId}/${path}`,
      );
      expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    },
  );

  it('the review queue and a student’s checklist hold no compliance file', async () => {
    const studentOfB = await createStudent(orgB);
    const queue = await send<unknown>(orgB.owner, 'GET', '/review/files');
    const checklist = await session.request('GET', `/students/${studentOfB}/checklist`);
    expect(JSON.stringify(queue)).not.toContain(ofB.documentId);
    expect(checklist.body).not.toContain(ofB.documentId);
  });

  it('B’s owner downloads the released licence file with a short-lived link, and it is audited', async () => {
    const link = await send<{ expiresInSeconds: number }>(
      orgB.owner,
      'POST',
      `/compliance/documents/${ofB.documentId}/download-link`,
    );
    expect(link.expiresInSeconds).toBeLessThanOrEqual(300);
    const events = await runWithContext({ requestId: 'test', actor: orgB.owner.actor }, () =>
      db.tenant.auditEvent.findMany({
        where: { resourceId: ofB.documentId },
        select: { action: true },
      }),
    );
    expect(events.map((event) => event.action)).toEqual(
      expect.arrayContaining([
        'compliance_document.upload_start',
        'compliance_document.upload_complete',
        'document.release',
        'compliance_document.download',
      ]),
    );
  });

  it('B’s branch manager may read the licence file but not upload one', async () => {
    session.signInAs(orgB.manager);
    const check = await session.request('GET', `/compliance/documents/${ofB.documentId}/check`);
    expect(check.json()).toMatchObject({ outcome: 'clean' });
    const ticket = await session.request('POST', '/compliance/documents/upload-ticket', {
      purpose: 'licence',
      subjectId: ofB.licenceId,
    });
    expect(ticket.json()).toMatchObject({ error: { code: 'forbidden' } });
  });
});

describe('the daily compliance run', () => {
  it('creates one renewal task per threshold, however often it runs, and keeps one run pending', async () => {
    const daily = await buildSessionApp(db, { recurring: true });
    try {
      const org = await createTestOrganisation(db, 'compliance-daily');
      daily.signInAs(org.owner);
      const recorded = await daily.request(
        'POST',
        `/compliance/branches/${org.branchId}/licences`,
        {
          number: 'SYNTH-LICENCE-DAILY',
          issuingBody: 'Synthetic issuing body',
          issuedOn: '2026-01-01',
          expiresOn: new Date(daily.clock.now().getTime() + 20 * 86_400_000)
            .toISOString()
            .slice(0, 10),
        },
      );
      expect(recorded.statusCode).toBe(200);

      expect(await daily.runJobs(org.orgId)).toBe(1);
      // A second worker pass the same day: the next run is not due, nothing is created.
      expect(await daily.runJobs(org.orgId)).toBe(0);
      // The next day's run: the 30-day reminder exists, so no second task.
      daily.clock.advance(86_400_000);
      expect(await daily.runJobs(org.orgId)).toBe(1);

      const state = await runWithContext(
        { requestId: 'test', actor: org.owner.actor },
        async () => ({
          tasks: await db.tenant.task.findMany({
            where: { assigneeMemberId: org.owner.memberId },
            select: { id: true, branchId: true },
          }),
          reminders: await db.tenant.licenceReminder.findMany({ select: { threshold: true } }),
          pending: await db.tenant.job.count({
            where: { kind: 'compliance.daily', status: { in: ['queued', 'running'] } },
          }),
        }),
      );
      expect(state.tasks).toHaveLength(1);
      expect(state.tasks[0]?.branchId).toBe(org.branchId);
      expect(state.reminders).toEqual([{ threshold: 'days_30' }]);
      expect(state.pending).toBe(1);
      expect(daily.jobFaults).toEqual([]);
    } finally {
      await daily.app.close();
    }
  });
});
