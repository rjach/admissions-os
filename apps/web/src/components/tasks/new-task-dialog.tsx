import { ShortTextSchema, type CreateTaskBody } from '@aos/shared';
import {
  Button,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FormMessage,
  Input,
  todayIso,
  toast,
  type DatePreset,
  useLiveErrors,
} from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { MemberPicker } from '@/components/pickers';
import { ApiError } from '@/lib/api-client';
import { endOfLocalDay } from '@/lib/format';
import { createTask } from '@/lib/tasks-actions';
import { useTaskRefresh } from './task-row';
import { failureSentence } from '@/lib/restricted-errors';

const DUE_PRESETS: readonly DatePreset[] = [
  { label: 'Today', days: 0 },
  { label: 'Tomorrow', days: 1 },
  { label: 'In 3 days', days: 3 },
  { label: 'In a week', days: 7 },
];

export type TaskSubject = { type: 'student'; id: string } | { type: 'lead'; id: string };

interface TaskErrors {
  title?: string;
  due?: string;
}

function validate(title: string, due: string): TaskErrors {
  const errors: TaskErrors = {};
  if (!ShortTextSchema.safeParse(title).success) errors.title = 'Say what needs doing.';
  if (!due) errors.due = 'Choose when it is due.';
  return errors;
}

function failureMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'not_found') {
    return 'That person or record is no longer available. Choose again.';
  }
  if (error instanceof ApiError && error.code === 'forbidden') {
    return 'You can only give tasks to people on your team.';
  }
  return failureSentence(error, 'Could not add the task. Check your connection and try again.');
}

function bodyOf(
  form: { title: string; due: string; assignee: string | null },
  subject?: TaskSubject,
) {
  const body: CreateTaskBody = { title: form.title, dueAt: endOfLocalDay(form.due) };
  if (form.assignee) body.assigneeMemberId = form.assignee;
  if (subject?.type === 'student') body.studentId = subject.id;
  if (subject?.type === 'lead') body.leadId = subject.id;
  return body;
}

/**
 * Adds a task, for oneself or a colleague, optionally about a student or an
 * enquiry. The record is fixed by where the dialog opens, never typed.
 */
export function NewTaskDialog({
  open,
  onOpenChange,
  subject,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subject?: TaskSubject;
}) {
  const refresh = useTaskRefresh();
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [assignee, setAssignee] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useLiveErrors<TaskErrors>({}, errorsNow, [
    title,
    due,
    assignee,
  ]);
  const create = useMutation({
    mutationFn: () => createTask(bodyOf({ title, due, assignee }, subject)),
    onSuccess: async () => {
      toast.success('Task added');
      await refresh();
      close();
    },
  });

  function close() {
    onOpenChange(false);
    create.reset();
    setTitle('');
    setDue('');
    setAssignee(null);
    setFieldErrors({});
  }

  /** The form's checks on what is on screen now. */
  function errorsNow(): TaskErrors {
    return validate(title, due);
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = errorsNow();
    setFieldErrors(errors);
    if (errors.title || errors.due) return;
    create.mutate();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : !create.isPending && close())}
    >
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>New task</DialogTitle>
            <DialogDescription>
              {subject?.type === 'student'
                ? 'A task about this student. It appears on their record and on the assignee’s day.'
                : subject?.type === 'lead'
                  ? 'A task about this enquiry. It appears on the enquiry and on the assignee’s day.'
                  : 'It appears on the assignee’s day until it is done.'}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="What needs doing" error={fieldErrors.title}>
              <Input
                placeholder="For example: call about the bank statement"
                autoComplete="off"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </Field>
            <Field label="Due" error={fieldErrors.due}>
              <DatePicker value={due} onChange={setDue} min={todayIso()} presets={DUE_PRESETS} />
            </Field>
            <Field label="Assigned to" hint="Leave empty to keep it yourself.">
              <MemberPicker value={assignee} onChange={setAssignee} placeholder="You" clearable />
            </Field>
          </div>
          {create.isError ? <FormMessage>{failureMessage(create.error)}</FormMessage> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={close} disabled={create.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={create.isPending}>
              {create.isPending ? 'Adding task' : 'Add task'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
