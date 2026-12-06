import { TaskChangeResultSchema, type CreateTaskBody, type UpdateTaskBody } from '@aos/shared';
import { apiRequest } from './api-client';
import { segment } from './query-string';

/* Changes to tasks, apart from the reads in tasks-api.ts so they load with the screen. */

export function createTask(body: CreateTaskBody) {
  return apiRequest('/tasks', TaskChangeResultSchema, { method: 'POST', body });
}

export function updateTask(taskId: string, body: UpdateTaskBody) {
  return apiRequest(`/tasks/${segment(taskId)}`, TaskChangeResultSchema, { method: 'PATCH', body });
}

/** Marks a task done, or open again. */
export function setTaskDone(taskId: string, done: boolean) {
  return apiRequest(
    `/tasks/${segment(taskId)}/${done ? 'complete' : 'reopen'}`,
    TaskChangeResultSchema,
    { method: 'POST', body: {} },
  );
}
