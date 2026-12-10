import { type Task } from '@aos/shared';
import { Badge, Checkbox, cn, toast } from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { RecordRow } from '@/components/record-list';
import { describeDue, formatDate } from '@/lib/format';
import { homeKeys } from '@/lib/home-api';
import { taskKeys } from '@/lib/tasks-api';
import { setTaskDone } from '@/lib/tasks-actions';
import { restrictionOf } from '@/lib/restricted-errors';

const DUE_TONES = { overdue: 'danger', today: 'warning', later: 'neutral' } as const;

/** Refreshes every list a task appears in: task lists and the person's day. */
export function useTaskRefresh() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: taskKeys.all() }),
      queryClient.invalidateQueries({ queryKey: homeKeys.today() }),
    ]);
}

function SubjectLink({ subject }: { subject: NonNullable<Task['subject']> }) {
  // The task carries only the record's ID, not its name (tasks.ts): open the record to see who.
  return subject.type === 'student' ? (
    <Link
      to="/students/$studentId"
      params={{ studentId: subject.id }}
      className="text-primary-ink hover:underline"
    >
      Open the student
    </Link>
  ) : (
    <Link
      to="/leads/$leadId"
      params={{ leadId: subject.id }}
      className="text-primary-ink hover:underline"
    >
      Open the enquiry
    </Link>
  );
}

/**
 * One task with a box to mark it done. Done tasks stay in place, struck
 * through, until the list refreshes, so a slip of the finger can be undone.
 */
export function TaskRow({
  task,
  showSubject = true,
  showAssignee = false,
  now,
}: {
  task: Task;
  showSubject?: boolean;
  showAssignee?: boolean;
  now: Date;
}) {
  const refresh = useTaskRefresh();
  const toggle = useMutation({
    mutationFn: (done: boolean) => setTaskDone(task.id, done),
    onSuccess: async (_, done) => {
      toast.success(done ? 'Task done' : 'Task reopened');
      await refresh();
    },
    onError: (error) => {
      // A suspension or a support session already has its own toast.
      if (!restrictionOf(error)) toast.error('Could not change the task. Try again.');
    },
  });
  const done = toggle.isPending ? toggle.variables : task.state === 'done';
  const due = describeDue(task.dueAt, now);

  return (
    <RecordRow className="items-start">
      <Checkbox
        className="mt-0.5 pointer-coarse:size-5"
        checked={done}
        disabled={toggle.isPending}
        aria-label={done ? `Reopen: ${task.title}` : `Mark done: ${task.title}`}
        onCheckedChange={(next) => toggle.mutate(next === true)}
      />
      <div className="min-w-0 flex-1">
        <p className={cn('text-sm break-words', done && 'text-muted-foreground line-through')}>
          {task.title}
        </p>
        <p className="text-muted-foreground mt-0.5 flex flex-wrap gap-x-3 text-[13px]">
          {showAssignee && task.assignee ? <span>{task.assignee.name}</span> : null}
          {showSubject && task.subject ? <SubjectLink subject={task.subject} /> : null}
          {task.state === 'done' && task.completedAt ? (
            <span className="tabular">Done {formatDate(task.completedAt)}</span>
          ) : null}
        </p>
      </div>
      {task.state === 'open' ? (
        <Badge tone={DUE_TONES[due.tone]} className="tabular">
          {due.label}
        </Badge>
      ) : null}
    </RecordRow>
  );
}
