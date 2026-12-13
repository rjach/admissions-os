import { can, ObjectIdSchema, TASK_STATES, type Role } from '@aos/shared';
import { Button, Crumb, ListSkeleton, Page, PageHeader, SegmentedControl } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import * as z from 'zod/mini';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { MemberPicker } from '@/components/pickers';
import { FilterBar, RecordList, ShowMore } from '@/components/record-list';
import { AllDoneState, ErrorState, NoRecordsState } from '@/components/states';
import { NewTaskDialog } from '@/components/tasks/new-task-dialog';
import { TaskRow } from '@/components/tasks/task-row';
import { ApiError } from '@/lib/api-client';
import { directoryQueryOptions } from '@/lib/members-api';
import { pickValidSearch } from '@/lib/search-params';
import { taskListQueryOptions, type TaskFilters } from '@/lib/tasks-api';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { pageHead } from '@/lib/page-title';

const crumbs = <Crumb current>Tasks</Crumb>;

const TASK_SEARCH = { state: z.enum(TASK_STATES), assigneeMemberId: ObjectIdSchema };

/** Managers may look at a colleague's tasks; everyone else sees their own. */
const SEES_OTHERS: readonly Role[] = ['owner', 'branch_manager'];

function filtersOf(search: {
  state?: TaskFilters['state'];
  assigneeMemberId?: string;
}): TaskFilters {
  return { state: search.state ?? 'open', assigneeMemberId: search.assigneeMemberId };
}

export const Route = createFileRoute('/_authed/tasks')({
  head: () => pageHead('Tasks'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  validateSearch: (raw: Record<string, unknown>) => pickValidSearch(TASK_SEARCH, raw),
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    if (!can(context.session.role, 'task.read')) return;
    if (SEES_OTHERS.includes(context.session.role)) {
      void context.queryClient.query(directoryQueryOptions).catch(ignorePrefetchFailure);
    }
    await context.queryClient.infiniteQuery(taskListQueryOptions(filtersOf(deps)));
  },
  pendingComponent: () => <ListPageSkeleton crumbs={crumbs} label="Loading tasks" filters={1} />,
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: TasksScreen,
});

function TasksScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'task.read')) return <PageNoAccess crumbs={crumbs} />;
  return <TasksBody role={role} />;
}

function TasksBody({ role }: { role: Role }) {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const filters = filtersOf(search);
  const [adding, setAdding] = useState(false);
  const setSearch = (next: Partial<typeof search>) =>
    void navigate({ search: (previous) => ({ ...previous, ...next }), replace: true });
  const newTask = can(role, 'task.create') ? (
    <Button onClick={() => setAdding(true)}>
      <Plus aria-hidden="true" />
      New task
    </Button>
  ) : null;

  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Tasks"
        description="Who does what by when. Soonest due first."
        actions={newTask}
      />
      <FilterBar>
        <SegmentedControl
          aria-label="Show"
          value={filters.state ?? 'open'}
          onChange={(state) => setSearch({ state: state === 'open' ? undefined : state })}
          options={[
            { value: 'open', label: 'Open' },
            { value: 'done', label: 'Done' },
          ]}
        />
        {SEES_OTHERS.includes(role) ? (
          <MemberPicker
            aria-label="Assigned to"
            value={search.assigneeMemberId ?? null}
            onChange={(assigneeMemberId) =>
              setSearch({ assigneeMemberId: assigneeMemberId ?? undefined })
            }
            placeholder="My tasks"
            clearable
          />
        ) : null}
      </FilterBar>
      <TaskList filters={filters} newTask={newTask} />
      <NewTaskDialog open={adding} onOpenChange={setAdding} />
    </Page>
  );
}

function TaskList({ filters, newTask }: { filters: TaskFilters; newTask: ReactNode }) {
  const tasks = useInfiniteQuery(taskListQueryOptions(filters));
  const now = new Date();
  if (tasks.isPending) return <ListSkeleton rows={6} label="Loading tasks" />;
  if (tasks.isError) {
    if (tasks.error instanceof ApiError && tasks.error.code === 'forbidden') {
      return (
        <NoRecordsState
          title="These tasks are not yours to see"
          description="You can see your own tasks and those of people in your branches."
        />
      );
    }
    return <ErrorState error={tasks.error} onRetry={() => void tasks.refetch()} />;
  }
  const rows = tasks.data.pages.flatMap((page) => page.items);
  if (rows.length === 0) {
    return filters.state === 'done' ? (
      <NoRecordsState
        title="No finished tasks"
        description="Tasks marked done appear here, with the day they were done."
      />
    ) : (
      <AllDoneState
        title="No open tasks"
        description="Tasks given to you, or that you give yourself, appear here until they are done."
        action={newTask}
      />
    );
  }
  return (
    <>
      <RecordList label="Tasks">
        {rows.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            now={now}
            showAssignee={Boolean(filters.assigneeMemberId)}
          />
        ))}
      </RecordList>
      <ShowMore {...tasks} failedText="Could not load more tasks. Try again." />
    </>
  );
}
