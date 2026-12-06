import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createDatabase, type Database } from '../../platform/db/database';
import { SYNTHETIC } from '../../test/synthetic';
import {
  buildSessionApp,
  createTestOrganisation,
  syntheticPhone,
  type SessionApp,
  type TestOrganisation,
} from '../../test/tenant-harness';

/** Tasks against the real database: isolation between organisations and who may act. */

let db: Database;
let session: SessionApp;
let orgA: TestOrganisation;
let orgB: TestOrganisation;
let taskOfB: string;
let studentOfB: string;

const due = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  session = await buildSessionApp(db);
  orgA = await createTestOrganisation(db, 'tasks-a');
  orgB = await createTestOrganisation(db, 'tasks-b');
  session.signInAs(orgB.owner);
  const student = await session.request('POST', '/students', {
    fullName: SYNTHETIC.studentName,
    phone: syntheticPhone(),
    branchId: orgB.branchId,
  });
  studentOfB = student.json<{ studentId: string }>().studentId;
  const task = await session.request('POST', '/tasks', {
    title: 'Synthetic task of B',
    dueAt: due(1),
    studentId: studentOfB,
  });
  taskOfB = task.json<{ taskId: string }>().taskId;
});

afterAll(async () => {
  await session.app.close();
  await db.disconnect();
});

describe('organisation A cannot reach organisation B’s task', () => {
  it.each<[string, 'POST' | 'PATCH', string, Record<string, unknown> | undefined]>([
    ['change it', 'PATCH', '', { title: 'Taken over' }],
    ['complete it', 'POST', '/complete', undefined],
    ['reopen it', 'POST', '/reopen', undefined],
  ])('cannot %s', async (_label, method, suffix, body) => {
    session.signInAs(orgA.owner);
    const response = await session.request(method, `/tasks/${taskOfB}${suffix}`, body);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('cannot list tasks about B’s student', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request('GET', `/tasks?studentId=${studentOfB}`);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('cannot create a task about B’s student', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request('POST', '/tasks', {
      title: 'Synthetic',
      dueAt: due(1),
      studentId: studentOfB,
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('cannot assign a task to B’s member', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request('POST', '/tasks', {
      title: 'Synthetic',
      dueAt: due(1),
      assigneeMemberId: orgB.counsellor.memberId,
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('left it open', async () => {
    session.signInAs(orgB.owner);
    const response = await session.request('GET', `/tasks?studentId=${studentOfB}`);
    expect(response.json()).toMatchObject({
      items: [{ id: taskOfB, state: 'open', title: 'Synthetic task of B' }],
    });
  });
});

describe('inside one organisation', () => {
  it('lists my tasks soonest first across pages, and lets the assignee complete one', async () => {
    session.signInAs(orgA.owner);
    for (const days of [3, 1, 2]) {
      await session.request('POST', '/tasks', {
        title: `Synthetic ${days.toString()}`,
        dueAt: due(days),
        assigneeMemberId: orgA.counsellor.memberId,
      });
    }
    session.signInAs(orgA.counsellor);
    const first = await session.request('GET', '/tasks?limit=2');
    const firstPage = first.json<{ items: { id: string; title: string }[]; nextCursor: string }>();
    expect(firstPage.items.map((item) => item.title)).toEqual(['Synthetic 1', 'Synthetic 2']);
    const second = await session.request(
      'GET',
      `/tasks?limit=2&cursor=${encodeURIComponent(firstPage.nextCursor)}`,
    );
    expect(second.json<{ items: { title: string }[] }>().items.map((i) => i.title)).toEqual([
      'Synthetic 3',
    ]);

    const taskId = firstPage.items[0]?.id ?? '';
    expect((await session.request('POST', `/tasks/${taskId}/complete`)).statusCode).toBe(200);
    const done = await session.request('POST', `/tasks/${taskId}/complete`);
    expect(done.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('hides another person’s task from a counsellor', async () => {
    session.signInAs(orgA.owner);
    const own = await session.request('POST', '/tasks', { title: 'Synthetic', dueAt: due(1) });
    const taskId = own.json<{ taskId: string }>().taskId;
    session.signInAs(orgA.counsellor);
    const response = await session.request('POST', `/tasks/${taskId}/complete`);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});
