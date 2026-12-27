import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { runWithContext } from '../../platform/context';
import { createDatabase, type Database } from '../../platform/db/database';
import { SYNTHETIC_MALWARE_MARKER } from '../../test/fake-storage';
import { captureLogs, type CapturedLogger } from '../../test/log-capture';
import { findSyntheticData, SYNTHETIC } from '../../test/synthetic';
import {
  buildSessionApp,
  createTestOrganisation,
  recordCurrentConsent,
  syntheticPhone,
  type SessionApp,
  type TestMember,
  type TestOrganisation,
} from '../../test/tenant-harness';

/**
 * Documents, agreements and templates against the real database, through the
 * real routes. Organisation A tries every route on organisation B's records,
 * and on its own student with B's record IDs, and gets not_found. Then one
 * file goes the whole way: agreement signed, checklist uploaded and approved,
 * file approved, and the student moves on.
 */

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH';

interface Ticket {
  documentId: string;
  fields: Record<string, string>;
}

interface ChecklistView {
  checklist: {
    undetermined: unknown[];
    items: { id: string; documentType: string; status: string }[];
    fileReviewState: string;
  } | null;
}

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

const REASON = { reason: 'Synthetic reason text' };

const AGREEMENT_DETAILS = {
  services: 'Course counselling and application lodging (synthetic)',
  fees: 'Counselling fee per the published schedule (synthetic)',
  institutions: 'Synthetic University',
};

let db: Database;
/** Every line the app logs in this file, at the most verbose level. */
let logs: CapturedLogger;
let session: SessionApp;
let orgA: TestOrganisation;
let orgB: TestOrganisation;

const ofB = { student: '', item: '', document: '', agreement: '', template: '' };
let studentOfA = '';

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

async function createStudent(org: TestOrganisation): Promise<string> {
  const created = await send<{ studentId: string }>(org.owner, 'POST', '/students', {
    fullName: SYNTHETIC.studentName,
    phone: syntheticPhone(),
    branchId: org.branchId,
    destinationCountry: 'AU',
    counsellorMemberId: org.counsellor.memberId,
  });
  return created.studentId;
}

async function setUpFile(org: TestOrganisation, studentId: string): Promise<void> {
  await send(org.owner, 'PUT', '/organisation', {
    legalName: 'Synthetic Consultancy Pvt Ltd',
    licenceNumber: 'SYNTHETIC-LICENCE-000',
  });
  await send(org.owner, 'PATCH', `/branches/${org.branchId}`, {
    address: 'Synthetic Street 0, Synthetic City',
  });
  await send(org.owner, 'POST', '/templates/defaults');
  await send(org.owner, 'POST', `/students/${studentId}/checklist`, { facts: ALL_FACTS });
}

async function agreementTemplateOf(org: TestOrganisation): Promise<string> {
  const list = await send<{ items: { id: string }[] }>(
    org.owner,
    'GET',
    '/templates?kind=agreement',
  );
  const [template] = list.items;
  if (!template) throw new Error('no agreement template installed');
  return template.id;
}

async function checklistOf(member: TestMember, studentId: string): Promise<ChecklistView> {
  return send<ChecklistView>(member, 'GET', `/students/${studentId}/checklist`);
}

/**
 * Plays the browser and the worker: ticket, put the file, complete (which
 * only queues the check), run the organisation's due jobs, then read the
 * outcome the screen would poll.
 */
async function upload(
  member: TestMember,
  studentId: string,
  ticketUrl: string,
  bytes?: Buffer,
): Promise<{ documentId: string; outcome: string }> {
  const ticket = await send<Ticket>(member, 'POST', ticketUrl);
  const storageKey = ticket.fields.public_id;
  if (!storageKey) throw new Error('ticket without a key');
  session.storage.put(storageKey, bytes ? { bytes } : {});
  const received = await send<{ outcome: string }>(
    member,
    'POST',
    `/students/${studentId}/documents/${ticket.documentId}/complete`,
  );
  if (received.outcome !== 'pending') throw new Error(`completion answered ${received.outcome}`);
  await session.runJobs(member.actor.orgId);
  return send(member, 'GET', `/students/${studentId}/documents/${ticket.documentId}/check`);
}

async function auditActionsFor(org: TestOrganisation, resourceId: string): Promise<string[]> {
  const events = await runWithContext({ requestId: 'test', actor: org.owner.actor }, () =>
    db.tenant.auditEvent.findMany({
      where: { resourceId },
      select: { action: true },
      orderBy: { occurredAt: 'asc' },
    }),
  );
  return events.map((event) => event.action);
}

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  logs = captureLogs('trace');
  session = await buildSessionApp(db, { logger: logs.logger });
  orgA = await createTestOrganisation(db, 'documents-a');
  orgB = await createTestOrganisation(db, 'documents-b');

  ofB.student = await createStudent(orgB);
  await setUpFile(orgB, ofB.student);
  const [item] = (await checklistOf(orgB.owner, ofB.student)).checklist?.items ?? [];
  if (!item) throw new Error('B has no checklist item');
  ofB.item = item.id;
  ofB.document = (
    await upload(
      orgB.owner,
      ofB.student,
      `/students/${ofB.student}/checklist/items/${item.id}/upload-ticket`,
    )
  ).documentId;
  ofB.template = await agreementTemplateOf(orgB);
  ofB.agreement = (
    await send<{ agreementId: string }>(orgB.owner, 'POST', `/students/${ofB.student}/agreements`, {
      templateId: ofB.template,
      ...AGREEMENT_DETAILS,
    })
  ).agreementId;

  studentOfA = await createStudent(orgA);
  await setUpFile(orgA, studentOfA);
});

afterAll(async () => {
  expect(session.jobFaults).toEqual([]);
  await session.app.close();
  await db.disconnect();
});

type RouteCase = [string, Method, string, Record<string, unknown>?];

/**
 * Cases hold tokens (`:student`, `:item`, ...) replaced when each test runs:
 * `it.each` builds its cases before `beforeAll` has created B's records.
 */
function fill(text: string, student: string): string {
  return text
    .replaceAll(':student', student)
    .replaceAll(':item', ofB.item)
    .replaceAll(':document', ofB.document)
    .replaceAll(':agreement', ofB.agreement)
    .replaceAll(':template', ofB.template);
}

/** Routes that name one of B's records below a student. */
const RECORD_ROUTES: RouteCase[] = [
  ['read the item documents', 'GET', '/students/:student/checklist/items/:item/documents'],
  [
    'mark the item not applicable',
    'POST',
    '/students/:student/checklist/items/:item/not-applicable',
    REASON,
  ],
  ['reopen the item', 'POST', '/students/:student/checklist/items/:item/reopen'],
  [
    'take an upload ticket for the item',
    'POST',
    '/students/:student/checklist/items/:item/upload-ticket',
  ],
  ['complete the upload', 'POST', '/students/:student/documents/:document/complete'],
  ['read the upload check', 'GET', '/students/:student/documents/:document/check'],
  ['get a download link', 'POST', '/students/:student/documents/:document/download-link'],
  ['start review', 'POST', '/students/:student/documents/:document/start-review'],
  ['approve the document', 'POST', '/students/:student/documents/:document/approve'],
  ['return the document', 'POST', '/students/:student/documents/:document/return', REASON],
  ['read the agreement', 'GET', '/students/:student/agreements/:agreement'],
  [
    'record the agreement as sent',
    'POST',
    '/students/:student/agreements/:agreement/sent',
    { channel: 'in_person' },
  ],
  [
    'take an upload ticket for the agreement',
    'POST',
    '/students/:student/agreements/:agreement/upload-ticket',
  ],
  [
    'generate an agreement from the template',
    'POST',
    '/students/:student/agreements',
    { templateId: ':template', ...AGREEMENT_DETAILS },
  ],
];

/** Routes on the student file itself. */
const STUDENT_ROUTES: RouteCase[] = [
  ['read the checklist', 'GET', '/students/:student/checklist'],
  ['generate the checklist', 'POST', '/students/:student/checklist', { facts: {} }],
  ['reveal the checklist facts', 'POST', '/students/:student/checklist/reveal-facts'],
  [
    'add a checklist item',
    'POST',
    '/students/:student/checklist/items',
    { documentType: 'np.passport' },
  ],
  ['approve the file', 'POST', '/students/:student/file-approval'],
  ['revoke the file approval', 'POST', '/students/:student/file-approval/revoke', REASON],
  ['list the agreements', 'GET', '/students/:student/agreements'],
];

const TEMPLATE_ROUTES: RouteCase[] = [
  ['read', 'GET', '/templates/:template'],
  ['list the versions of', 'GET', '/templates/:template/versions'],
  [
    'save a version of',
    'POST',
    '/templates/:template/versions',
    { body: 'Synthetic {{student.full_name}}' },
  ],
  ['rename', 'PATCH', '/templates/:template', { name: 'Taken over' }],
];

async function expectNotFound(student: string, [, method, url, body]: RouteCase): Promise<void> {
  session.signInAs(orgA.owner);
  const payload = body
    ? (JSON.parse(fill(JSON.stringify(body), student)) as Record<string, unknown>)
    : undefined;
  const response = await session.request(method, fill(url, student), payload);
  expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  expect(response.statusCode).toBe(404);
}

describe('organisation A cannot reach organisation B’s records', () => {
  it.each(RECORD_ROUTES)('cannot %s on B’s student', async (...route) => {
    await expectNotFound(ofB.student, route);
  });

  it.each(RECORD_ROUTES)('cannot %s with B’s IDs under its own student', async (...route) => {
    await expectNotFound(studentOfA, route);
  });

  it.each(STUDENT_ROUTES)('cannot %s of B’s student', async (...route) => {
    await expectNotFound(ofB.student, route);
  });

  it.each(TEMPLATE_ROUTES)('cannot %s B’s template', async (...route) => {
    await expectNotFound(ofB.student, route);
  });

  it('does not see B’s file in its review queue', async () => {
    const queue = await send<{ items: { studentId: string }[] }>(
      orgA.owner,
      'GET',
      '/review/files?limit=100',
    );
    expect(queue.items.map((file) => file.studentId)).not.toContain(ofB.student);
  });

  it('does not list B’s templates', async () => {
    const list = await send<{ items: { id: string }[] }>(orgA.owner, 'GET', '/templates?limit=100');
    expect(list.items.map((template) => template.id)).not.toContain(ofB.template);
  });

  it('left B’s records unchanged', async () => {
    const checklist = await checklistOf(orgB.owner, ofB.student);
    expect(checklist.checklist?.items.find((item) => item.id === ofB.item)?.status).toBe(
      'uploaded',
    );
    const agreement = await send<{ status: string }>(
      orgB.owner,
      'GET',
      `/students/${ofB.student}/agreements/${ofB.agreement}`,
    );
    expect(agreement.status).toBe('draft');
    const template = await send<{ name: string; currentVersion: number }>(
      orgB.owner,
      'GET',
      `/templates/${ofB.template}`,
    );
    expect(template).toMatchObject({
      name: 'Student service agreement (default)',
      currentVersion: 1,
    });
  });
});

describe('one file from agreement to approval', () => {
  let agreementId = '';

  it('blocks the move to documents until the agreement is signed', async () => {
    await recordCurrentConsent(db, orgA, studentOfA);
    session.signInAs(orgA.owner);
    const response = await session.request('POST', `/students/${studentOfA}/stage`, {
      stage: 'documents',
    });
    expect(response.json()).toMatchObject({
      error: { code: 'conflict', issues: [{ path: 'gate', message: 'signed_agreement' }] },
    });
  });

  it('generates, hands over and signs the agreement through the upload check', async () => {
    const templateId = await agreementTemplateOf(orgA);
    agreementId = (
      await send<{ agreementId: string }>(
        orgA.counsellor,
        'POST',
        `/students/${studentOfA}/agreements`,
        {
          templateId,
          ...AGREEMENT_DETAILS,
        },
      )
    ).agreementId;
    await send(orgA.counsellor, 'POST', `/students/${studentOfA}/agreements/${agreementId}/sent`, {
      channel: 'in_person',
    });
    const signed = await upload(
      orgA.owner,
      studentOfA,
      `/students/${studentOfA}/agreements/${agreementId}/upload-ticket`,
    );
    expect(signed.outcome).toBe('clean');
    const agreement = await send<{ status: string; signedDocument: { id: string } | null }>(
      orgA.owner,
      'GET',
      `/students/${studentOfA}/agreements/${agreementId}`,
    );
    expect(agreement).toMatchObject({
      status: 'signed',
      signedDocument: { id: signed.documentId },
    });
    expect(await auditActionsFor(orgA, agreementId)).toEqual([
      'agreement.generate',
      'agreement.send_record',
      'agreement.sign',
    ]);
  });

  it('moves to documents once the agreement is signed', async () => {
    await send(orgA.owner, 'POST', `/students/${studentOfA}/stage`, { stage: 'documents' });
  });

  it('keeps a file that fails the scan in quarantine and the item missing', async () => {
    const [item] = (await checklistOf(orgA.owner, studentOfA)).checklist?.items ?? [];
    if (!item) throw new Error('no item');
    const rejected = await upload(
      orgA.owner,
      studentOfA,
      `/students/${studentOfA}/checklist/items/${item.id}/upload-ticket`,
      Buffer.from(`%PDF-1.7\n${SYNTHETIC_MALWARE_MARKER}\n`, 'latin1'),
    );
    expect(rejected.outcome).toBe('rejected');
    const after = await checklistOf(orgA.owner, studentOfA);
    expect(after.checklist?.items.find((row) => row.id === item.id)?.status).toBe('missing');
  });

  it('shows the file to its documentation officer in the queue once documents arrive', async () => {
    await send(orgA.manager, 'POST', `/students/${studentOfA}/assign`, {
      documentationOfficerMemberId: orgA.officer.memberId,
    });
    const [item] = (await checklistOf(orgA.owner, studentOfA)).checklist?.items ?? [];
    if (!item) throw new Error('no item');
    await upload(
      orgA.owner,
      studentOfA,
      `/students/${studentOfA}/checklist/items/${item.id}/upload-ticket`,
    );
    const queue = await send<{ items: { studentId: string; state: string }[] }>(
      orgA.officer,
      'GET',
      `/review/files?limit=100&documentationOfficerMemberId=${orgA.officer.memberId}`,
    );
    expect(queue.items).toContainEqual(
      expect.objectContaining({ studentId: studentOfA, state: 'documents_awaiting_review' }),
    );
  });

  it('refuses file approval while documents are not settled', async () => {
    session.signInAs(orgA.officer);
    const response = await session.request('POST', `/students/${studentOfA}/file-approval`);
    expect(response.json()).toMatchObject({
      error: { code: 'conflict', issues: [{ path: 'file', message: 'items_not_settled' }] },
    });
  });

  it('approves each document, then the file, and the student moves to applications', async () => {
    const view = await checklistOf(orgA.officer, studentOfA);
    expect(view.checklist?.undetermined).toEqual([]);
    for (const item of view.checklist?.items ?? []) {
      const documentId =
        item.status === 'uploaded'
          ? await currentDocumentOf(item.id)
          : (
              await upload(
                orgA.officer,
                studentOfA,
                `/students/${studentOfA}/checklist/items/${item.id}/upload-ticket`,
              )
            ).documentId;
      await send(orgA.officer, 'POST', `/students/${studentOfA}/documents/${documentId}/approve`);
    }
    expect((await checklistOf(orgA.officer, studentOfA)).checklist?.fileReviewState).toBe(
      'ready_for_approval',
    );
    await send(orgA.officer, 'POST', `/students/${studentOfA}/file-approval`);
    expect((await checklistOf(orgA.officer, studentOfA)).checklist?.fileReviewState).toBe(
      'approved',
    );
    expect(await auditActionsFor(orgA, studentOfA)).toContain('file.approve');
    // Moving to applications is file staff's step (STUDENT_STAGE_MACHINE).
    await send(orgA.officer, 'POST', `/students/${studentOfA}/stage`, { stage: 'applications' });
  });

  it('audits every download link and caps its lifetime', async () => {
    const [item] = (await checklistOf(orgA.owner, studentOfA)).checklist?.items ?? [];
    if (!item) throw new Error('no item');
    const documentId = await currentDocumentOf(item.id);
    const link = await send<{ expiresInSeconds: number }>(
      orgA.officer,
      'POST',
      `/students/${studentOfA}/documents/${documentId}/download-link`,
    );
    expect(link.expiresInSeconds).toBeLessThanOrEqual(300);
    expect(await auditActionsFor(orgA, documentId)).toContain('document.download');
  });

  it('withdraws the file approval when a new version is uploaded', async () => {
    const [item] = (await checklistOf(orgA.owner, studentOfA)).checklist?.items ?? [];
    if (!item) throw new Error('no item');
    const previous = await currentDocumentOf(item.id);
    await upload(
      orgA.owner,
      studentOfA,
      `/students/${studentOfA}/checklist/items/${item.id}/upload-ticket`,
    );
    const view = await checklistOf(orgA.owner, studentOfA);
    expect(view.checklist?.fileReviewState).toBe('documents_awaiting_review');
    const versions = await send<{ items: { id: string; status: string }[] }>(
      orgA.owner,
      'GET',
      `/students/${studentOfA}/checklist/items/${item.id}/documents`,
    );
    expect(versions.items.find((version) => version.id === previous)?.status).toBe('superseded');
  });
});

async function currentDocumentOf(itemId: string): Promise<string> {
  const versions = await send<{ items: { id: string; status: string }[] }>(
    orgA.owner,
    'GET',
    `/students/${studentOfA}/checklist/items/${itemId}/documents`,
  );
  const current = versions.items.find((version) => version.status === 'current');
  if (!current) throw new Error('no current document');
  return current.id;
}

describe('a document never uploaded', () => {
  // Items are created without currentDocumentId, so the field is absent in MongoDB, not null.
  // A guard that matched only `null` refused every never-uploaded item (finding B-005).
  let studentId = '';
  let itemId = '';

  beforeAll(async () => {
    studentId = await createStudent(orgA);
    await recordCurrentConsent(db, orgA, studentId);
    await send(orgA.manager, 'POST', `/students/${studentId}/assign`, {
      documentationOfficerMemberId: orgA.officer.memberId,
    });
    await send(orgA.owner, 'POST', `/students/${studentId}/checklist`, { facts: ALL_FACTS });
    const [item] = (await checklistOf(orgA.owner, studentId)).checklist?.items ?? [];
    if (!item) throw new Error('no item');
    itemId = item.id;
  });

  it('can be marked not applicable with a reason', async () => {
    await send(
      orgA.officer,
      'POST',
      `/students/${studentId}/checklist/items/${itemId}/not-applicable`,
      REASON,
    );
    const after = await checklistOf(orgA.owner, studentId);
    expect(after.checklist?.items.find((row) => row.id === itemId)?.status).toBe('not_applicable');
  });

  it('can be put back on the list as missing', async () => {
    await send(orgA.officer, 'POST', `/students/${studentId}/checklist/items/${itemId}/reopen`);
    const after = await checklistOf(orgA.owner, studentId);
    expect(after.checklist?.items.find((row) => row.id === itemId)?.status).toBe('missing');
  });
});

describe('personal data sent through these routes never reaches the logs', () => {
  it('logs no synthetic value from reasons, template text or agreement details', async () => {
    const [item] = (await checklistOf(orgA.owner, studentOfA)).checklist?.items ?? [];
    if (!item) throw new Error('no item');
    const documentId = await currentDocumentOf(item.id);
    const personal = `${SYNTHETIC.passportNumber} ${SYNTHETIC.email}`;
    session.signInAs(orgA.officer);
    await session.request('POST', `/students/${studentOfA}/documents/${documentId}/return`, {
      reason: `Passport page unreadable: ${personal}`,
    });
    session.signInAs(orgA.owner);
    await session.request('POST', '/templates', {
      kind: 'letter',
      name: 'Synthetic letter',
      language: 'en',
      body: `Dear {{student.full_name}}, ${personal}`,
    });
    // Refused for its wording: the refusal must not log the text either.
    await session.request('POST', '/templates', {
      kind: 'letter',
      name: 'Synthetic letter',
      language: 'en',
      body: `Your visa is guaranteed, ${personal}`,
    });
    await session.request('POST', `/students/${studentOfA}/agreements`, {
      templateId: await agreementTemplateOf(orgA),
      ...AGREEMENT_DETAILS,
      fees: `Fee for ${personal}`,
    });
    expect(logs.lines.length).toBeGreaterThan(0);
    expect(findSyntheticData(logs.lines.join('\n'))).toBeUndefined();
  });
});
