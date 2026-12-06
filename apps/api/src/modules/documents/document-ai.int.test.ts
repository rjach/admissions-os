import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { runWithContext } from '../../platform/context';
import { createDatabase, type Database } from '../../platform/db/database';
import { deriveFieldKey } from '../../platform/field-encryption';
import { captureLogs, type CapturedLogger } from '../../test/log-capture';
import { findSyntheticData, SYNTHETIC } from '../../test/synthetic';
import {
  buildSessionApp,
  createTestOrganisation,
  syntheticPhone,
  type SessionApp,
  type TestMember,
  type TestOrganisation,
} from '../../test/tenant-harness';
import { type ReadValue } from './consistency';
import { sealReadValues } from './document-ai-records';

/**
 * AI readings and findings against the real database, through the real
 * routes. Organisation A tries every new route on organisation B's records,
 * and on its own student with B's record IDs, and gets not_found. Then A's
 * own file goes through a consistency run, a reveal and a decision.
 *
 * Readings are written straight to the database here: the route that asks a
 * model to read a document is not served yet (see document-reading.service.ts).
 */

type Method = 'GET' | 'POST';

const ENCRYPTION_KEY = randomBytes(32);
const FIELD_KEY = deriveFieldKey(ENCRYPTION_KEY);
const REASON = { outcome: 'resolved', reason: 'Synthetic reason text' };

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

let db: Database;
let logs: CapturedLogger;
let session: SessionApp;
let orgA: TestOrganisation;
let orgB: TestOrganisation;

interface FileOf {
  student: string;
  passport: string;
  citizenship: string;
  extraction: string;
  finding: string;
}

const ofA: FileOf = { student: '', passport: '', citizenship: '', extraction: '', finding: '' };
const ofB: FileOf = { student: '', passport: '', citizenship: '', extraction: '', finding: '' };

async function send<T>(
  member: TestMember,
  method: Method | 'PUT',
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

async function upload(member: TestMember, studentId: string, itemId: string): Promise<string> {
  const ticket = await send<{ documentId: string; fields: Record<string, string> }>(
    member,
    'POST',
    `/students/${studentId}/checklist/items/${itemId}/upload-ticket`,
  );
  const storageKey = ticket.fields.public_id;
  if (!storageKey) throw new Error('ticket without a key');
  session.storage.put(storageKey);
  await send(member, 'POST', `/students/${studentId}/documents/${ticket.documentId}/complete`);
  await session.runJobs(member.actor.orgId);
  return ticket.documentId;
}

function dob(
  written: string,
  calendar: 'AD' | 'BS',
  year: number,
  month: number,
  day: number,
): ReadValue {
  return {
    key: 'date_of_birth',
    valueAsWritten: written,
    script: null,
    date: { calendar, year, month, day },
  };
}

/** A reading saved as the reading service saves one. Synthetic values. */
async function saveReading(
  org: TestOrganisation,
  studentId: string,
  documentId: string,
  documentType: string,
  values: ReadValue[],
): Promise<string> {
  return runWithContext({ requestId: 'seed', actor: org.owner.actor }, async () => {
    const item = await db.tenant.document.findFirstOrThrow({
      where: { id: documentId },
      select: { checklistItemId: true },
    });
    const created = await db.tenant.documentExtraction.create({
      data: {
        orgId: org.orgId,
        studentId,
        documentId,
        checklistItemId: item.checklistItemId ?? '',
        documentType,
        aiRunId: randomBytes(12).toString('hex'),
        model: 'claude-opus-5-5',
        promptVersion: '1',
        readability: 'readable',
        qualityNotes: [],
        instructionsFound: false,
        fields: values.map((value) => ({
          key: value.key,
          status: 'read',
          confidence: 'high',
          calendar: value.date?.calendar ?? null,
          page: 1,
          region: null,
          needsPerson: false,
        })),
        valuesSealed: sealReadValues(FIELD_KEY, org.orgId, values),
        requestedByMemberId: org.manager.memberId,
        current: true,
      },
      select: { id: true },
    });
    return created.id;
  });
}

/** A student whose passport and citizenship certificate are uploaded and read. */
async function fileWithReadings(org: TestOrganisation, into: FileOf): Promise<void> {
  const created = await send<{ studentId: string }>(org.owner, 'POST', '/students', {
    fullName: SYNTHETIC.studentName,
    phone: syntheticPhone(),
    branchId: org.branchId,
    destinationCountry: 'AU',
    counsellorMemberId: org.counsellor.memberId,
  });
  into.student = created.studentId;
  await send(org.owner, 'POST', `/students/${into.student}/checklist`, { facts: ALL_FACTS });
  const checklist = await send<{ checklist: { items: { id: string; documentType: string }[] } }>(
    org.owner,
    'GET',
    `/students/${into.student}/checklist`,
  );
  const itemOf = (type: string) => {
    const item = checklist.checklist.items.find((candidate) => candidate.documentType === type);
    if (!item) throw new Error(`no ${type} item`);
    return item.id;
  };
  into.passport = await upload(org.manager, into.student, itemOf('np.passport'));
  into.citizenship = await upload(org.manager, into.student, itemOf('np.citizenship'));
  into.extraction = await saveReading(org, into.student, into.passport, 'np.passport', [
    { key: 'passport_number', valueAsWritten: SYNTHETIC.passportNumber, script: null, date: null },
    dob('01 AUG 2002', 'AD', 2002, 8, 1),
  ]);
  await saveReading(org, into.student, into.citizenship, 'np.citizenship', [
    {
      key: 'citizenship_number',
      valueAsWritten: SYNTHETIC.citizenshipNumber,
      script: null,
      date: null,
    },
    dob('2059-04-12', 'BS', 2059, 4, 12),
  ]);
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
  session = await buildSessionApp(db, { logger: logs.logger, encryptionKey: ENCRYPTION_KEY });
  orgA = await createTestOrganisation(db, 'document-ai-a');
  orgB = await createTestOrganisation(db, 'document-ai-b');
  await fileWithReadings(orgA, ofA);
  await fileWithReadings(orgB, ofB);
  await send(orgB.manager, 'POST', `/students/${ofB.student}/consistency-checks`);
  const findings = await send<{ items: { id: string }[] }>(
    orgB.manager,
    'GET',
    `/students/${ofB.student}/findings`,
  );
  ofB.finding = findings.items[0]?.id ?? '';
});

afterAll(async () => {
  await session.app.close();
  await db.disconnect();
});

function fill(text: string, student: string): string {
  return text
    .replaceAll(':student', student)
    .replaceAll(':document', ofB.passport)
    .replaceAll(':extraction', ofB.extraction)
    .replaceAll(':finding', ofB.finding);
}

const RECORD_ROUTES: [string, Method, string, Record<string, unknown>?][] = [
  ['read the document reading', 'GET', '/students/:student/documents/:document/ai'],
  ['ask AI to read the document', 'POST', '/students/:student/documents/:document/read'],
  ['reveal the reading', 'POST', '/students/:student/extractions/:extraction/reveal'],
  ['reveal the finding', 'POST', '/students/:student/findings/:finding/reveal'],
  ['decide the finding', 'POST', '/students/:student/findings/:finding/decision', REASON],
];

const STUDENT_ROUTES: [string, Method, string][] = [
  ['read the file view', 'GET', '/students/:student/document-ai'],
  ['list the findings', 'GET', '/students/:student/findings'],
  ['run the consistency checks', 'POST', '/students/:student/consistency-checks'],
];

describe('another organisation’s records', () => {
  it('B has a finding to try', () => {
    expect(ofB.finding).toMatch(/^[0-9a-f]{24}$/);
  });

  it.each([...RECORD_ROUTES, ...STUDENT_ROUTES])(
    'A cannot %s on B’s student',
    async (_name, method, url, body?: Record<string, unknown>) => {
      session.signInAs(orgA.manager);
      const response = await session.request(method, fill(url, ofB.student), body);
      expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    },
  );

  it.each(RECORD_ROUTES)(
    'A cannot %s with B’s record ID under its own student',
    async (_name, method, url, body) => {
      session.signInAs(orgA.manager);
      const response = await session.request(method, fill(url, ofA.student), body);
      expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    },
  );

  it('leaves B’s finding open and unrevealed', async () => {
    expect(await auditActionsFor(orgB, ofB.finding)).toEqual([]);
    const findings = await send<{ items: { id: string; status: string }[] }>(
      orgB.manager,
      'GET',
      `/students/${ofB.student}/findings?status=open`,
    );
    expect(findings.items.map((finding) => finding.id)).toContain(ofB.finding);
  });
});

describe('permissions', () => {
  it.each([
    ['GET', '/students/:student/document-ai'],
    ['POST', '/students/:student/consistency-checks'],
    ['POST', '/students/:student/documents/000000000000000000000000/read'],
  ] as const)('refuses a counsellor %s %s', async (method, url) => {
    session.signInAs(orgA.counsellor);
    const response = await session.request(method, url.replace(':student', ofA.student));
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });
});

describe('one file, read and checked', () => {
  it('shows the readings masked, with AI reading unavailable', async () => {
    const view = await send<{
      aiReading: { available: boolean; reason: string };
      documents: { documentId: string; extraction: { aiProduced: boolean } | null }[];
    }>(orgA.manager, 'GET', `/students/${ofA.student}/document-ai`);
    // The response now also carries the reason in plain words.
    expect(view.aiReading).toMatchObject({ available: false, reason: 'not_set_up' });
    const read = view.documents.filter((document) => document.extraction !== null);
    expect(read.map((document) => document.documentId).sort()).toEqual(
      [ofA.passport, ofA.citizenship].sort(),
    );
  });

  it('raises the calendar finding once, however often it runs', async () => {
    const first = await send<{ findingsOpened: number; extractionsCompared: number }>(
      orgA.manager,
      'POST',
      `/students/${ofA.student}/consistency-checks`,
    );
    const second = await send<{ findingsOpened: number }>(
      orgA.manager,
      'POST',
      `/students/${ofA.student}/consistency-checks`,
    );
    expect(first).toMatchObject({ extractionsCompared: 2, findingsOpened: 1 });
    expect(second.findingsOpened).toBe(0);
    expect(await auditActionsFor(orgA, ofA.student)).toContain('consistency.run');
  });

  it('lists the finding for one document, and none for a document it does not name', async () => {
    const forPassport = await send<{ items: { checkCode: string; observationEn: string }[] }>(
      orgA.manager,
      'GET',
      `/students/${ofA.student}/findings?documentId=${ofA.passport}`,
    );
    expect(forPassport.items).toEqual([
      expect.objectContaining({
        checkCode: 'date_calendars_differ',
        observationEn:
          'Date of birth is written in BS on the citizenship certificate and in AD on the passport. Compare the two dates by hand; BS dates are not converted yet.',
      }),
    ]);
    const forOther = await send<{ items: unknown[] }>(
      orgA.manager,
      'GET',
      `/students/${ofA.student}/findings?documentId=${ofB.passport}`,
    );
    expect(forOther.items).toEqual([]);
  });

  it('reveals the two dates as written, audited, and blocks file approval until decided', async () => {
    const findings = await send<{ items: { id: string }[] }>(
      orgA.manager,
      'GET',
      `/students/${ofA.student}/findings?status=open`,
    );
    const findingId = findings.items[0]?.id ?? '';
    const revealed = await send<{ values: { valueAsWritten: string; calendar: string }[] }>(
      orgA.manager,
      'POST',
      `/students/${ofA.student}/findings/${findingId}/reveal`,
    );
    expect(revealed.values.map((value) => [value.valueAsWritten, value.calendar])).toEqual([
      ['2059-04-12', 'BS'],
      ['01 AUG 2002', 'AD'],
    ]);

    await send(orgA.manager, 'POST', `/students/${ofA.student}/findings/${findingId}/decision`, {
      outcome: 'accepted',
      reason: 'Both dates checked against the calendar by hand',
    });
    expect(await auditActionsFor(orgA, findingId)).toEqual(['finding.reveal', 'finding.decide']);
    const open = await send<{ items: unknown[] }>(
      orgA.manager,
      'GET',
      `/students/${ofA.student}/findings?status=open`,
    );
    expect(open.items).toEqual([]);
  });

  it('reveals a reading’s values, audited', async () => {
    const revealed = await send<{ values: { key: string; valueAsWritten: string }[] }>(
      orgA.manager,
      'POST',
      `/students/${ofA.student}/extractions/${ofA.extraction}/reveal`,
    );
    expect(revealed.values.map((value) => value.key)).toEqual(['passport_number', 'date_of_birth']);
    expect(await auditActionsFor(orgA, ofA.extraction)).toEqual(['extraction.reveal']);
  });

  it('raises the check again on a replaced document, and outdates the open finding it replaces', async () => {
    const checklist = await send<{ checklist: { items: { id: string; documentType: string }[] } }>(
      orgA.manager,
      'GET',
      `/students/${ofA.student}/checklist`,
    );
    const citizenshipItem = checklist.checklist.items.find(
      (item) => item.documentType === 'np.citizenship',
    );
    const replaceCitizenship = async (): Promise<string> => {
      const replacement = await upload(orgA.manager, ofA.student, citizenshipItem?.id ?? '');
      await saveReading(orgA, ofA.student, replacement, 'np.citizenship', [
        dob('2059-04-12', 'BS', 2059, 4, 12),
      ]);
      await send(orgA.manager, 'POST', `/students/${ofA.student}/consistency-checks`);
      return replacement;
    };
    const openFindings = () =>
      send<{ items: { id: string; documents: { documentId: string }[] }[] }>(
        orgA.manager,
        'GET',
        `/students/${ofA.student}/findings?status=open`,
      );

    const first = await replaceCitizenship();
    const [raisedOnFirst] = (await openFindings()).items;
    expect(raisedOnFirst?.documents.map((document) => document.documentId)).toContain(first);

    const second = await replaceCitizenship();
    const open = (await openFindings()).items;
    expect(open).toHaveLength(1);
    expect(open[0]?.documents.map((document) => document.documentId)).toContain(second);
    const outdated = await send<{ items: { id: string }[] }>(
      orgA.manager,
      'GET',
      `/students/${ofA.student}/findings?status=outdated`,
    );
    expect(outdated.items.map((finding) => finding.id)).toEqual([raisedOnFirst?.id]);
  });

  it('logs no synthetic value from any request in this file', () => {
    expect(findSyntheticData(logs.lines.join('\n'))).toBeUndefined();
  });
});
