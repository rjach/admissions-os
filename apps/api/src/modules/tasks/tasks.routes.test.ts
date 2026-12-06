import { describe, expect, it } from 'vitest';
import { auditActionsOf } from '../../test/fake-tenant';
import {
  actorAs,
  BRANCH,
  call,
  describeRouteContracts,
  fakeWithMember,
  ME,
  OTHER_MEMBER,
  RECORD,
  type Fake,
} from '../../test/route-contract';
import { decodeTaskCursor, encodeTaskCursor } from './task-cursor';
import { taskRoutes } from './tasks.routes';

const NOW = new Date('2026-12-06T10:00:00.000Z');
const routes = taskRoutes({ clock: () => NOW });
const STUDENT = '111111111111111111111111';
const newTask = { title: 'Synthetic follow-up', dueAt: '2026-12-08T04:00:00.000Z' };

describeRouteContracts(routes, [
  {
    name: 'GET /tasks',
    method: 'GET',
    url: '/tasks',
    action: 'task.read',
    invalid: { url: '/tasks?cursor=SYNTHETIC-C', echo: 'SYNTHETIC-C' },
  },
  {
    name: 'GET /tasks about a student',
    method: 'GET',
    url: `/tasks?studentId=${STUDENT}`,
    action: 'task.read',
    readsRecord: true,
  },
  {
    name: 'POST /tasks',
    method: 'POST',
    url: '/tasks',
    action: 'task.create',
    body: newTask,
    invalid: { body: { ...newTask, dueAt: 'SYNTHETIC-DATE' }, echo: 'SYNTHETIC-DATE' },
  },
  {
    name: 'POST /tasks about a student',
    method: 'POST',
    url: '/tasks',
    action: 'task.create',
    body: { ...newTask, studentId: STUDENT },
    invalid: { body: { ...newTask, studentId: STUDENT, leadId: RECORD }, echo: RECORD },
    readsRecord: true,
  },
  {
    name: 'PATCH /tasks/:taskId',
    method: 'PATCH',
    url: `/tasks/${RECORD}`,
    action: 'task.update',
    body: { title: 'Synthetic' },
    invalid: { body: { title: '' }, echo: 'nothing-to-echo' },
    readsRecord: true,
  },
  {
    name: 'POST /tasks/:taskId/complete',
    method: 'POST',
    url: `/tasks/${RECORD}/complete`,
    action: 'task.update',
    readsRecord: true,
  },
  {
    name: 'POST /tasks/:taskId/reopen',
    method: 'POST',
    url: `/tasks/${RECORD}/reopen`,
    action: 'task.update',
    readsRecord: true,
  },
]);

function withTask(fake: Fake, task: Record<string, unknown> = {}) {
  fake.tenant.task?.findUnique?.mockResolvedValue({
    id: RECORD,
    state: 'open',
    assigneeMemberId: OTHER_MEMBER,
    createdByMemberId: OTHER_MEMBER,
    branchId: BRANCH,
    ...task,
  });
  return fake;
}

describe('task cursor', () => {
  it('reads back what it wrote', () => {
    const row = { dueAt: NOW, id: RECORD };
    expect(decodeTaskCursor(encodeTaskCursor(row))).toEqual(row);
  });

  it.each(['1.2.3', 'abc.eeeeeeeeeeeeeeeeeeeeeeee', `-1.${RECORD}`, `1.${'z'.repeat(24)}`])(
    'refuses %s',
    (cursor) => {
      expect(() => decodeTaskCursor(cursor)).toThrow();
    },
  );
});

describe('GET /tasks', () => {
  it('lists the caller’s own tasks, soonest first', async () => {
    const fake = fakeWithMember();
    await call(routes, fake, actorAs('finance'), { method: 'GET', url: '/tasks' });
    expect(fake.tenant.task?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: [{ dueAt: 'asc' }, { id: 'asc' }] }),
    );
    expect(JSON.stringify(fake.tenant.task?.findMany?.mock.calls[0]?.[0])).toContain(
      `"assigneeMemberId":"${ME}"`,
    );
  });

  it('refuses a counsellor asking for a colleague’s tasks', async () => {
    const response = await call(routes, fakeWithMember(), actorAs('counsellor'), {
      method: 'GET',
      url: `/tasks?assigneeMemberId=${OTHER_MEMBER}`,
    });
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });

  it('lets a branch manager see a colleague in their branch', async () => {
    const fake = fakeWithMember();
    fake.tenant.membership?.findUnique?.mockResolvedValue({ branchIds: [BRANCH] });
    const response = await call(routes, fake, actorAs('branch_manager'), {
      method: 'GET',
      url: `/tasks?assigneeMemberId=${OTHER_MEMBER}`,
    });
    expect(response.statusCode).toBe(200);
  });
});

describe('POST /tasks', () => {
  it('creates the creator’s own task and audits', async () => {
    const fake = fakeWithMember();
    fake.tenant.membership?.findUnique?.mockResolvedValue({
      id: ME,
      role: 'finance',
      status: 'active',
      branchIds: [],
    });
    fake.tenant.task?.create?.mockResolvedValue({ id: RECORD });
    const response = await call(routes, fake, actorAs('finance'), {
      method: 'POST',
      url: '/tasks',
      body: newTask,
    });
    expect(response.json()).toEqual({ taskId: RECORD });
    expect(fake.tenant.task?.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          assigneeMemberId: ME,
          createdByMemberId: ME,
          studentId: null,
          branchId: null,
        }) as unknown,
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['task.create']);
  });
});

describe('changing a task', () => {
  it('hides a colleague’s task from a counsellor', async () => {
    const fake = withTask(fakeWithMember());
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `/tasks/${RECORD}/complete`,
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('lets the assignee complete it, and audits', async () => {
    const fake = withTask(fakeWithMember(), { assigneeMemberId: ME });
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `/tasks/${RECORD}/complete`,
    });
    expect(response.json()).toEqual({ taskId: RECORD });
    expect(fake.tenant.task?.updateMany).toHaveBeenCalledWith({
      where: { id: RECORD, state: 'open' },
      data: { state: 'done', completedAt: NOW, completedByMemberId: ME },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['task.complete']);
  });

  it('lets a branch manager act on a task in their branch', async () => {
    const fake = withTask(fakeWithMember());
    const response = await call(routes, fake, actorAs('branch_manager'), {
      method: 'POST',
      url: `/tasks/${RECORD}/complete`,
    });
    expect(response.statusCode).toBe(200);
  });

  it('reports a conflict for a task already done', async () => {
    const fake = withTask(fakeWithMember(), { assigneeMemberId: ME });
    fake.tenant.task?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `/tasks/${RECORD}/complete`,
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('refuses to edit a done task', async () => {
    const fake = withTask(fakeWithMember(), { assigneeMemberId: ME, state: 'done' });
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'PATCH',
      url: `/tasks/${RECORD}`,
      body: { title: 'Synthetic' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });
});
