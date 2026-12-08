import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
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

/** /today and /dashboard against the real database: only the organisation's own work. */

let db: Database;
let session: SessionApp;
let orgA: TestOrganisation;
let orgB: TestOrganisation;

async function addStudent(org: TestOrganisation, stage?: string): Promise<string> {
  session.signInAs(org.owner);
  const created = await session.request('POST', '/students', {
    fullName: SYNTHETIC.studentName,
    phone: syntheticPhone(),
    branchId: org.branchId,
  });
  const studentId = created.json<{ studentId: string }>().studentId;
  if (stage) {
    await recordCurrentConsent(db, org, studentId);
    await recordSignedAgreement(db, org, studentId);
    await session.request('POST', `/students/${studentId}/assign`, {
      documentationOfficerMemberId: org.officer.memberId,
    });
    await session.request('POST', `/students/${studentId}/stage`, { stage });
  }
  return studentId;
}

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  session = await buildSessionApp(db);
  orgA = await createTestOrganisation(db, 'home-a');
  orgB = await createTestOrganisation(db, 'home-b');
  await addStudent(orgB, 'documents');
  await addStudent(orgB);
  session.signInAs(orgB.owner);
  await session.request('POST', '/tasks', {
    title: 'Synthetic',
    dueAt: new Date(Date.now() + 86_400_000).toISOString(),
    assigneeMemberId: orgB.officer.memberId,
  });
});

afterAll(async () => {
  await session.app.close();
  await db.disconnect();
});

describe('/today', () => {
  it('shows a documentation officer their files and tasks, and nothing of another organisation', async () => {
    const own = await addStudent(orgA, 'documents');
    session.signInAs(orgA.officer);
    const response = await session.request('GET', '/today');
    expect(response.json()).toMatchObject({
      tasks: { total: 0, items: [] },
      followUps: { total: 0 },
      filesWaitingOnMe: { total: 1, items: [{ id: own, stage: 'documents' }] },
    });
  });
});

describe('/dashboard', () => {
  it('counts only the organisation’s own students', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request('GET', '/dashboard');
    const body = response.json<{
      branches: { id: string }[];
      students: { branchId: string; stage: string; count: number }[];
    }>();
    expect(body.branches.map((branch) => branch.id)).toEqual([orgA.branchId]);
    expect(body.students).toEqual([{ branchId: orgA.branchId, stage: 'documents', count: 1 }]);
  });

  it('refuses a counsellor', async () => {
    session.signInAs(orgA.counsellor);
    expect((await session.request('GET', '/dashboard')).statusCode).toBe(403);
  });
});
