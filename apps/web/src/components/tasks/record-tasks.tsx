import { can, type Role } from '@aos/shared';
import { Button, ListSkeleton, Section } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { RecordList, ShowMore } from '@/components/record-list';
import { AllDoneState, ErrorState } from '@/components/states';
import { taskListQueryOptions } from '@/lib/tasks-api';
import { NewTaskDialog, type TaskSubject } from './new-task-dialog';
import { TaskRow } from './task-row';

/**
 * The open tasks about one student or enquiry, with a way to add one. Loads
 * on its own, so the rest of the record shows while it arrives.
 */
export function RecordTasks({ subject, role }: { subject: TaskSubject; role: Role }) {
  const filters =
    subject.type === 'student'
      ? { studentId: subject.id, state: 'open' as const }
      : { leadId: subject.id, state: 'open' as const };
  const tasks = useInfiniteQuery(taskListQueryOptions(filters));
  const [adding, setAdding] = useState(false);
  const canCreate = can(role, 'task.create');
  const addButton = canCreate ? (
    <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
      <Plus aria-hidden="true" />
      New task
    </Button>
  ) : null;
  const rows = tasks.data?.pages.flatMap((page) => page.items) ?? [];
  const now = new Date();

  return (
    <Section title="Open tasks" actions={rows.length > 0 ? addButton : null} card={false}>
      {tasks.isPending ? (
        <ListSkeleton rows={2} label="Loading tasks" />
      ) : tasks.isError ? (
        <ErrorState error={tasks.error} onRetry={() => void tasks.refetch()} />
      ) : rows.length === 0 ? (
        <AllDoneState
          title="No open tasks"
          description="Tasks about this record appear here, with who does them and when they are due."
          action={addButton}
        />
      ) : (
        <>
          <RecordList label="Open tasks">
            {rows.map((task) => (
              <TaskRow key={task.id} task={task} showSubject={false} showAssignee now={now} />
            ))}
          </RecordList>
          <ShowMore {...tasks} failedText="Could not load more tasks. Try again." />
        </>
      )}
      {canCreate ? (
        <NewTaskDialog open={adding} onOpenChange={setAdding} subject={subject} />
      ) : null}
    </Section>
  );
}
