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
 * Students against the real database, through the real routes. Organisation A
 * tries every student route on organisation B's student and gets not_found;
 * inside one organisation, each role sees only its own scope.
 */

let db: Database;
let session: SessionApp;
let orgA: TestOrganisation;
let orgB: TestOrganisation;
let studentOfB: string;
const nameOfB = `${SYNTHETIC.studentName} B`;

async function createStudent(
  org: TestOrganisation,
  extra: Record<string, unknown> = {},
): Promise<string> {
  session.signInAs(org.owner);
  const response = await session.request('POST', '/students', {
    fullName: SYNTHETIC.studentName,
    phone: syntheticPhone(),
    branchId: org.branchId,
    ...extra,
  });
  if (response.statusCode !== 200) throw new Error(`create student: ${response.body}`);
  return response.json<{ studentId: string }>().studentId;
}

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  session = await buildSessionApp(db);
  orgA = await createTestOrganisation(db, 'students-a');
  orgB = await createTestOrganisation(db, 'students-b');
  studentOfB = await createStudent(orgB, {
    fullName: nameOfB,
    passportNumber: SYNTHETIC.passportNumber,
    counsellorMemberId: orgB.counsellor.memberId,
  });
  session.signInAs(orgB.owner);
  await session.request('POST', `/students/${studentOfB}/notes`, {
    kind: 'advice',
    text: 'Synthetic advice for B',
  });
});

afterAll(async () => {
  await session.app.close();
  await db.disconnect();
});

describe('organisation A cannot reach organisation B’s student', () => {
  it.each<[string, 'GET' | 'POST' | 'PATCH', string, Record<string, unknown> | undefined]>([
    ['read', 'GET', '', undefined],
    ['read the timeline', 'GET', '/timeline', undefined],
    ['change the profile', 'PATCH', '', { fullName: 'Taken over' }],
    ['assign', 'POST', '/assign', { counsellorMemberId: null }],
    ['change the stage', 'POST', '/stage', { stage: 'documents' }],
    ['reveal the passport number', 'POST', '/reveal/passport-number', undefined],
    ['reveal the date of birth', 'POST', '/reveal/date-of-birth', undefined],
    ['add a note', 'POST', '/notes', { kind: 'note', text: 'Synthetic' }],
  ])('cannot %s', async (_label, method, suffix, body) => {
    session.signInAs(orgA.owner);
    const response = await session.request(method, `/students/${studentOfB}${suffix}`, body);
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('does not list it', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request('GET', '/students?limit=100');
    const ids = response.json<{ items: { id: string }[] }>().items.map((item) => item.id);
    expect(ids).not.toContain(studentOfB);
  });

  it('does not find it by name', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request('POST', '/students/search', { text: nameOfB });
    expect(response.json()).toEqual({ items: [], nextCursor: null });
  });

  it('left it unchanged', async () => {
    session.signInAs(orgB.owner);
    const response = await session.request('GET', `/students/${studentOfB}`);
    expect(response.json()).toMatchObject({
      fullName: nameOfB,
      stage: 'onboarding',
      counsellor: { id: orgB.counsellor.memberId },
      sensitive: { passportNumber: { isSet: true } },
    });
  });
});

describe('scope inside one organisation', () => {
  let counselled: string;
  let unassigned: string;

  beforeAll(async () => {
    counselled = await createStudent(orgA, { counsellorMemberId: orgA.counsellor.memberId });
    unassigned = await createStudent(orgA);
  });

  it('shows a counsellor the students they counsel and no others', async () => {
    session.signInAs(orgA.counsellor);
    expect((await session.request('GET', `/students/${counselled}`)).statusCode).toBe(200);
    expect((await session.request('GET', `/students/${unassigned}`)).statusCode).toBe(404);
    const listed = await session.request('GET', '/students?limit=100');
    const ids = listed.json<{ items: { id: string }[] }>().items.map((item) => item.id);
    expect(ids).toContain(counselled);
    expect(ids).not.toContain(unassigned);
  });

  it('shows a branch manager every student of their branch', async () => {
    session.signInAs(orgA.manager);
    expect((await session.request('GET', `/students/${unassigned}`)).statusCode).toBe(200);
  });

  it('shows a documentation officer a file once it is assigned to them', async () => {
    session.signInAs(orgA.officer);
    expect((await session.request('GET', `/students/${unassigned}`)).statusCode).toBe(404);
    session.signInAs(orgA.manager);
    const assigned = await session.request('POST', `/students/${unassigned}/assign`, {
      documentationOfficerMemberId: orgA.officer.memberId,
    });
    expect(assigned.statusCode).toBe(200);
    session.signInAs(orgA.officer);
    expect((await session.request('GET', `/students/${unassigned}`)).statusCode).toBe(200);
  });

  it('refuses front desk', async () => {
    session.signInAs(orgA.frontDesk);
    expect((await session.request('GET', '/students')).statusCode).toBe(403);
  });

  it('filters by counsellor on the real query engine', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request(
      'GET',
      `/students?counsellorMemberId=${orgA.counsellor.memberId}&limit=100`,
    );
    const ids = response.json<{ items: { id: string }[] }>().items.map((item) => item.id);
    expect(ids).toEqual([counselled]);
  });
});

describe('sensitive fields', () => {
  let student: string;

  beforeAll(async () => {
    student = await createStudent(orgA, {
      passportNumber: SYNTHETIC.passportNumber,
      dateOfBirth: '2005-01-31',
    });
  });

  it('stores them sealed', async () => {
    const stored = await runWithContext({ requestId: 'test', actor: orgA.owner.actor }, () =>
      db.tenant.student.findUnique({
        where: { id: student },
        select: { passportNumberSealed: true, dateOfBirthSealed: true },
      }),
    );
    expect(stored?.passportNumberSealed).toBeTruthy();
    expect(JSON.stringify(stored)).not.toContain(SYNTHETIC.passportNumber);
    expect(JSON.stringify(stored)).not.toContain('2005-01-31');
  });

  it('reveals one in clear and writes the audit event in the same change', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request('POST', `/students/${student}/reveal/passport-number`);
    expect(response.json()).toEqual({
      studentId: student,
      field: 'passportNumber',
      value: SYNTHETIC.passportNumber,
    });
    const events = await runWithContext({ requestId: 'test', actor: orgA.owner.actor }, () =>
      db.tenant.auditEvent.findMany({
        where: { resourceType: 'student', resourceId: student },
        select: { action: true },
      }),
    );
    expect(events.map((event) => event.action)).toContain('student.reveal_passport_number');
  });

  it('clears one when set to null', async () => {
    session.signInAs(orgA.owner);
    await session.request('PATCH', `/students/${student}`, { dateOfBirth: null });
    const read = await session.request('GET', `/students/${student}`);
    expect(read.json()).toMatchObject({ sensitive: { dateOfBirth: { isSet: false } } });
  });
});

describe('search, stage and timeline on the real database', () => {
  it('matches a name in any case and survives pattern characters', async () => {
    const student = await createStudent(orgA, { fullName: 'Synthetic Searchable Person' });
    session.signInAs(orgA.owner);
    const found = await session.request('POST', '/students/search', { text: 'searchable PERSON' });
    expect(found.json<{ items: { id: string }[] }>().items.map((item) => item.id)).toEqual([
      student,
    ]);
    const odd = await session.request('POST', '/students/search', { text: '.*(' });
    expect(odd.statusCode).toBe(200);
    expect(odd.json()).toEqual({ items: [], nextCursor: null });
  });

  it('records stage changes and shows them with notes and events, newest first', async () => {
    const student = await createStudent(orgA, { counsellorMemberId: orgA.counsellor.memberId });
    await recordCurrentConsent(db, orgA, student);
    await recordSignedAgreement(db, orgA, student);
    session.signInAs(orgA.counsellor);
    await session.request('POST', `/students/${student}/notes`, {
      kind: 'advice',
      text: 'Synthetic advice',
    });
    const moved = await session.request('POST', `/students/${student}/stage`, {
      stage: 'documents',
    });
    expect(moved.statusCode).toBe(200);
    const again = await session.request('POST', `/students/${student}/stage`, {
      stage: 'documents',
    });
    expect(again.json()).toMatchObject({ error: { code: 'forbidden' } });

    const timeline = await session.request('GET', `/students/${student}/timeline`);
    const items = timeline.json<{ items: { kind: string; action?: string }[] }>().items;
    expect(items.map((item) => item.kind)).toEqual(['stage_change', 'note', 'event']);
    expect(items[2]).toMatchObject({ action: 'student.create' });

    const firstPage = await session.request('GET', `/students/${student}/timeline?limit=1`);
    const cursor = firstPage.json<{ nextCursor: string }>().nextCursor;
    const secondPage = await session.request(
      'GET',
      `/students/${student}/timeline?limit=1&cursor=${cursor}`,
    );
    expect(secondPage.json<{ items: { kind: string }[] }>().items[0]?.kind).toBe('note');
  });
});
