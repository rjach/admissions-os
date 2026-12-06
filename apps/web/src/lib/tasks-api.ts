import { pageOf, TaskSchema, type TASK_STATES } from '@aos/shared';
import { infiniteQueryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { withQuery } from './query-string';

const TaskPageSchema = pageOf(TaskSchema);

export type TaskState = (typeof TASK_STATES)[number];

/**
 * Which tasks to list. About a student or a lead: every task on that record.
 * Otherwise the tasks of one person, the caller when no one is named.
 */
export interface TaskFilters {
  state?: TaskState | undefined;
  studentId?: string | undefined;
  leadId?: string | undefined;
  assigneeMemberId?: string | undefined;
}

export const taskKeys = {
  all: () => ['tasks'] as const,
  list: (filters: TaskFilters) => [...taskKeys.all(), 'list', filters] as const,
};

export function taskListQueryOptions(filters: TaskFilters) {
  return infiniteQueryOptions({
    queryKey: taskKeys.list(filters),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(withQuery('/tasks', { ...filters, cursor: pageParam }), TaskPageSchema, {
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}
