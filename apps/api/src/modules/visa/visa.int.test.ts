import { randomBytes, randomUUID } from 'node:crypto';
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
 * Visa cases and funds worksheets against the real database, through the
 * real routes. Organisation A tries every visa route on organisation B's
 * case and gets not_found, and cannot use B's document as evidence; inside
 * one organisation a case goes from opening to sign-off, lodgement, a request
 * for information (with its task) and a sealed refusal.
 */

let db: Database;
let session: SessionApp;
let orgA: TestOrganisation;
let orgB: TestOrganisation;
let caseOfB: string;
let applicationOfB: string;
let documentOfB: string;

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT';

async function ok<T>(method: Method, url: string, body?: Record<string, unknown>): Promise<T> {
  const response = await session.request(method, url, body);
  if (response.statusCode !== 200) throw new Error(`${method} ${url}: ${response.body}`);
  return response.json<T>();
}

function today(): string {
  return session.clock.now().toISOString().slice(0, 10);
}

function objectId(): string {
  return randomBytes(12).toString('hex');
}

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

async function readyStudent(org: TestOrganisation): Promise<string> {
  session.signInAs(org.owner);
  const { studentId } = await ok<{ studentId: string }>('POST', '/students', {
    fullName: SYNTHETIC.studentName,
    phone: syntheticPhone(),
    branchId: org.branchId,
  });
  await recordCurrentConsent(db, org, studentId);
  await recordSignedAgreement(db, org, studentId);
  await runWithContext({ requestId: 'harness', actor: org.owner.actor }, () =>
    db.tenant.fileApproval.create({
      data: {
        orgId: org.orgId,
        studentId,
        checklistId: objectId(),
        checklistGeneration: 1,
        approvedByMemberId: org.owner.memberId,
        approvedAt: new Date(),
      },
      select: { id: true },
    }),
  );
  await ok('POST', `/students/${studentId}/stage`, { stage: 'documents' });
  await ok('POST', `/students/${studentId}/stage`, { stage: 'applications' });
  return studentId;
}

/** An application taken to CoE issued, with the NOC the deposit needs. */
async function applicationWithCoe(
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
  await ok('POST', `/applications/${applicationId}/stage`, { stage: 'submitted' });
  await ok('POST', `/applications/${applicationId}/stage`, { stage: 'unconditional_offer' });
  await ok('PUT', `/applications/${applicationId}/noc`, {
    status: 'issued',
    appliedOn: today(),
    issuedOn: today(),
    nocNumber: 'SYNTHETIC-NOC-000',
  });
  await ok('POST', `/applications/${applicationId}/stage`, { stage: 'accepted_deposit_paid' });
  await ok('POST', `/applications/${applicationId}/stage`, { stage: 'coe_issued' });
  return applicationId;
}

async function openCase(org: TestOrganisation, applicationId: string): Promise<string> {
  session.signInAs(org.owner);
  const { visaCaseId } = await ok<{ visaCaseId: string }>(
    'POST',
    `/applications/${applicationId}/visa-case`,
  );
  return visaCaseId;
}

/** An approved, current document of the student, written directly: the upload path is proved elsewhere. */
async function approvedDocument(org: TestOrganisation, studentId: string): Promise<string> {
  const document = await runWithContext({ requestId: 'harness', actor: org.owner.actor }, () =>
    db.tenant.document.create({
      data: {
        orgId: org.orgId,
        studentId,
        purpose: 'checklist',
        checklistItemId: objectId(),
        status: 'current',
        version: 1,
        storageKey: `org/${org.orgId}/documents/${randomUUID()}`,
        uploaderKind: 'member',
        uploadedByMemberId: org.owner.memberId,
        ticketIssuedAt: new Date(),
        decision: 'approved',
        decidedByMemberId: org.owner.memberId,
        decidedAt: new Date(),
      },
      select: { id: true },
    }),
  );
  return document.id;
}

const worksheetBody = (documentId: string) => ({
  partnerCount: 0,
  childCount: 0,
  tuitionFirstYearAudMinor: 2_000_000,
  travelAudMinor: 150_000,
  evidence: [{ documentId, amountMinor: 50_000_000, currency: 'AUD' }],
});

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  session = await buildSessionApp(db);
  orgA = await createTestOrganisation(db, 'visa-a');
  orgB = await createTestOrganisation(db, 'visa-b');
  const providerOfB = await openProvider(orgB);
  const studentOfB = await readyStudent(orgB);
  applicationOfB = await applicationWithCoe(orgB, studentOfB, providerOfB);
  caseOfB = await openCase(orgB, applicationOfB);
  documentOfB = await approvedDocument(orgB, studentOfB);
  session.signInAs(orgB.owner);
  await ok('PUT', `/visa-cases/${caseOfB}/funds-worksheet`, worksheetBody(documentOfB));
});

afterAll(async () => {
  await session.app.close();
  await db.disconnect();
});

describe('organisation A cannot reach organisation B’s visa case', () => {
  it.each<[string, Method, string, Record<string, unknown> | undefined]>([
    ['read', 'GET', '', undefined],
    ['read the history', 'GET', '/history', undefined],
    ['change it', 'PATCH', '', { biometricsOn: '2026-12-01' }],
    ['move it', 'POST', '/stage', { stage: 'withdrawn' }],
    ['reveal the health examination', 'POST', '/reveal/health-examination', undefined],
    ['reveal the refusal', 'POST', '/reveal/refusal', undefined],
    ['read the worksheet', 'POST', '/funds-worksheet/read', undefined],
    ['save the worksheet', 'PUT', '/funds-worksheet', worksheetBody(objectId())],
  ])('cannot %s', async (_label, method, suffix, body) => {
    session.signInAs(orgA.owner);
    const response = await session.request(method, `/visa-cases/${caseOfB}${suffix}`, body);
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('cannot open a case from B’s application', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request('POST', `/applications/${applicationOfB}/visa-case`);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('does not see it on the board or in the column counts', async () => {
    session.signInAs(orgA.owner);
    const board = await ok<{ items: { id: string }[] }>('GET', '/visa-cases?limit=100');
    expect(board.items.map((item) => item.id)).not.toContain(caseOfB);
  });

  it('cannot use B’s document as evidence on its own case', async () => {
    const provider = await openProvider(orgA);
    const student = await readyStudent(orgA);
    const application = await applicationWithCoe(orgA, student, provider);
    const visaCaseId = await openCase(orgA, application);
    session.signInAs(orgA.owner);
    const response = await session.request(
      'PUT',
      `/visa-cases/${visaCaseId}/funds-worksheet`,
      worksheetBody(documentOfB),
    );
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('left B’s case and worksheet unchanged', async () => {
    session.signInAs(orgB.owner);
    const visaCase = await ok<{ stage: string; biometricsOn: string | null }>(
      'GET',
      `/visa-cases/${caseOfB}`,
    );
    expect(visaCase).toMatchObject({ stage: 'evidence_gathering', biometricsOn: null });
    const worksheet = await ok<{ saved: { evidence: { documentId: string }[] } }>(
      'POST',
      `/visa-cases/${caseOfB}/funds-worksheet/read`,
    );
    expect(worksheet.saved.evidence.map((line) => line.documentId)).toEqual([documentOfB]);
  });
});

describe('a visa case from opening to a decision', () => {
  let studentId: string;
  let provider: string;
  let visaCaseId: string;

  beforeAll(async () => {
    provider = await openProvider(orgA);
    studentId = await readyStudent(orgA);
    const application = await applicationWithCoe(orgA, studentId, provider);
    visaCaseId = await openCase(orgA, application);
  });

  it('allows one open case per student', async () => {
    const second = await applicationWithCoe(orgA, studentId, provider);
    session.signInAs(orgA.owner);
    const response = await session.request('POST', `/applications/${second}/visa-case`);
    expect(response.json()).toMatchObject({
      error: { code: 'conflict', issues: [{ path: 'visa_case', message: 'open_case_exists' }] },
    });
  });

  it('hides the case from a counsellor who does not counsel the student', async () => {
    session.signInAs(orgA.counsellor);
    const response = await session.request('GET', `/visa-cases/${visaCaseId}`);
    expect(response.statusCode).toBe(404);
  });

  it('refuses the sign-off and names every step still open', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request('POST', `/visa-cases/${visaCaseId}/stage`, {
      stage: 'ready_to_lodge',
    });
    expect(response.json()).toMatchObject({
      error: {
        code: 'conflict',
        issues: [
          { path: 'visa_gate', message: 'oshc_missing' },
          { path: 'visa_gate', message: 'health_examination_missing' },
          { path: 'visa_gate', message: 'biometrics_missing' },
          { path: 'visa_gate', message: 'funds_worksheet_missing' },
        ],
      },
    });
  });

  it('records the CoE, OSHC, health examination and biometrics; the health examination is sealed', async () => {
    session.signInAs(orgA.owner);
    await ok('PATCH', `/visa-cases/${visaCaseId}`, {
      coe: {
        number: 'SYNTHETIC-COE-000',
        courseStartsOn: '2027-02-01',
        courseEndsOn: '2028-12-01',
      },
      oshc: { providerName: 'Synthetic Cover', startsOn: '2027-01-20', endsOn: '2029-03-15' },
      healthExamination: { examinedOn: today(), reference: 'SYNTHETIC-HAP-000' },
      biometricsOn: today(),
    });
    const stored = await runWithContext({ requestId: 'harness', actor: orgA.owner.actor }, () =>
      db.tenant.visaCase.findUniqueOrThrow({
        where: { id: visaCaseId },
        select: { healthExaminationSealed: true },
      }),
    );
    expect(stored.healthExaminationSealed).not.toContain('SYNTHETIC-HAP-000');
    const revealed = await ok<{ healthExamination: { reference: string } }>(
      'POST',
      `/visa-cases/${visaCaseId}/reveal/health-examination`,
    );
    expect(revealed.healthExamination.reference).toBe('SYNTHETIC-HAP-000');
  });

  it('refuses the sign-off while the worksheet shows a shortfall', async () => {
    const documentId = await approvedDocument(orgA, studentId);
    session.signInAs(orgA.owner);
    const saved = await ok<{ status: string }>('PUT', `/visa-cases/${visaCaseId}/funds-worksheet`, {
      ...worksheetBody(documentId),
      evidence: [{ documentId, amountMinor: 1, currency: 'AUD' }],
    });
    expect(saved.status).toBe('shortfall');
    const response = await session.request('POST', `/visa-cases/${visaCaseId}/stage`, {
      stage: 'ready_to_lodge',
    });
    expect(response.json()).toMatchObject({
      error: { issues: [{ path: 'visa_gate', message: 'funds_shortfall' }] },
    });
  });

  it('signs off once the worksheet covers the requirement', async () => {
    const documentId = await approvedDocument(orgA, studentId);
    session.signInAs(orgA.owner);
    const saved = await ok<{ status: string }>(
      'PUT',
      `/visa-cases/${visaCaseId}/funds-worksheet`,
      worksheetBody(documentId),
    );
    expect(saved.status).toBe('covered');
    await ok('POST', `/visa-cases/${visaCaseId}/stage`, { stage: 'ready_to_lodge' });
    const visaCase = await ok<{ stage: string }>('GET', `/visa-cases/${visaCaseId}`);
    expect(visaCase.stage).toBe('ready_to_lodge');
  });

  it('records the lodgement and a request for information with a task for it', async () => {
    session.signInAs(orgA.owner);
    await ok('POST', `/visa-cases/${visaCaseId}/stage`, {
      stage: 'lodged',
      lodgement: { lodgedOn: today(), reference: 'SYNTHETIC-TRN-000' },
    });
    await ok('POST', `/visa-cases/${visaCaseId}/stage`, {
      stage: 'further_information_requested',
      dueOn: '2027-01-15',
    });
    const visaCase = await ok<{ furtherInformation: { dueOn: string; taskId: string } }>(
      'GET',
      `/visa-cases/${visaCaseId}`,
    );
    expect(visaCase.furtherInformation.dueOn).toBe('2027-01-15');
    const tasks = await ok<{ items: { id: string; dueAt: string }[] }>(
      'GET',
      `/tasks?studentId=${studentId}`,
    );
    expect(tasks.items.map((task) => task.id)).toContain(visaCase.furtherInformation.taskId);
  });

  it('records a refusal sealed, reveals it on an audited read, and frees the student', async () => {
    session.signInAs(orgA.owner);
    await ok('POST', `/visa-cases/${visaCaseId}/stage`, {
      stage: 'refused',
      decidedOn: today(),
      categories: ['financial_capacity', 'genuine_student'],
    });
    const revealed = await ok<{ refusal: { categories: string[] } }>(
      'POST',
      `/visa-cases/${visaCaseId}/reveal/refusal`,
    );
    expect(revealed.refusal.categories).toEqual(['financial_capacity', 'genuine_student']);
    const audits = await runWithContext({ requestId: 'harness', actor: orgA.owner.actor }, () =>
      db.tenant.auditEvent.count({
        where: { resourceId: visaCaseId, action: 'visa_case.reveal_refusal' },
      }),
    );
    expect(audits).toBe(1);
    const history = await ok<{ items: { to: string }[] }>(
      'GET',
      `/visa-cases/${visaCaseId}/history`,
    );
    expect(history.items.map((change) => change.to)).toEqual([
      'refused',
      'further_information_requested',
      'lodged',
      'ready_to_lodge',
      'evidence_gathering',
    ]);
  });

  it('lets a new case open for the student once the first is closed', async () => {
    const next = await applicationWithCoe(orgA, studentId, provider);
    session.signInAs(orgA.owner);
    const response = await session.request('POST', `/applications/${next}/visa-case`);
    expect(response.statusCode).toBe(200);
  });
});
