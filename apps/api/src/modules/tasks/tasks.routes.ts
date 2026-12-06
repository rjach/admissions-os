import {
  CreateTaskBodySchema,
  pageOf,
  TaskChangeResultSchema,
  TaskListQuerySchema,
  TaskParamsSchema,
  TaskSchema,
  UpdateTaskBodySchema,
} from '@aos/shared';
import type { Clock } from '../../platform/auth/session';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import { findActorMemberId } from '../members';
import { createTask, listTasks, setTaskDone, updateTask } from './tasks.service';

const taskResource = (result: { taskId: string }) => ({ type: 'task', id: result.taskId });

/**
 * Task routes: list, create, change, complete, reopen.
 *
 * @param dependencies - The clock, for when a task is completed
 * @returns The routes, for routes.ts
 */
export function taskRoutes(dependencies: { clock: Clock }): RegisteredRoute[] {
  const { clock } = dependencies;
  const doneRoute = (done: boolean) =>
    tenantRoute({
      method: 'POST',
      url: done ? '/tasks/:taskId/complete' : '/tasks/:taskId/reopen',
      action: 'task.update',
      input: { params: TaskParamsSchema },
      output: TaskChangeResultSchema,
      audit: { action: done ? 'task.complete' : 'task.reopen', resource: taskResource },
      handler: async ({ db, actor, params }) =>
        setTaskDone(db, actor, await findActorMemberId(db, actor), {
          taskId: params.taskId,
          done,
          now: clock(),
        }),
    });

  return [
    tenantRoute({
      method: 'GET',
      url: '/tasks',
      action: 'task.read',
      input: { query: TaskListQuerySchema },
      output: pageOf(TaskSchema),
      handler: async ({ db, actor, query }) =>
        listTasks(db, actor, await findActorMemberId(db, actor), query),
    }),
    tenantRoute({
      method: 'POST',
      url: '/tasks',
      action: 'task.create',
      input: { body: CreateTaskBodySchema },
      output: TaskChangeResultSchema,
      audit: { action: 'task.create', resource: taskResource },
      handler: async ({ db, actor, body }) =>
        createTask(db, actor, await findActorMemberId(db, actor), body),
    }),
    tenantRoute({
      method: 'PATCH',
      url: '/tasks/:taskId',
      action: 'task.update',
      input: { params: TaskParamsSchema, body: UpdateTaskBodySchema },
      output: TaskChangeResultSchema,
      audit: { action: 'task.update', resource: taskResource },
      handler: async ({ db, actor, params, body }) =>
        updateTask(db, actor, await findActorMemberId(db, actor), { taskId: params.taskId, body }),
    }),
    doneRoute(true),
    doneRoute(false),
  ];
}
