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
  Textarea,
  todayIso,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode, type SubmitEvent } from 'react';
import { MemberPicker } from '@/components/pickers';
import {
  addGrievanceStep,
  assignGrievance,
  changeGrievanceStatus,
  resolveGrievance,
} from '@/lib/compliance-actions';
import { complianceKeys } from '@/lib/compliance-api';
import { complianceFailureMessage } from '@/lib/compliance-errors';

const NOTE_MAX = 4000;

/**
 * Refreshes one grievance, its steps, the lists and the board's count. A
 * refused move also refreshes, so the buttons match the status again.
 */
export function useGrievanceRefresh(grievanceId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [
        complianceKeys.grievance(grievanceId),
        complianceKeys.grievanceSteps(grievanceId),
        [...complianceKeys.grievances(), 'list'],
        complianceKeys.board(),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}

function noteError(text: string, required: boolean): string | undefined {
  const trimmed = text.trim();
  if (required && !trimmed) return 'Write what was done or decided.';
  if (trimmed.length > NOTE_MAX) return 'Keep this shorter.';
  return undefined;
}

function ActionDialog({
  title,
  description,
  submitLabel,
  pendingLabel,
  pending,
  failure,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  description: string;
  submitLabel: string;
  pendingLabel: string;
  pending: boolean;
  failure: string | null;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit();
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">{children}</div>
          {failure ? <FormMessage>{failure}</FormMessage> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" pending={pending}>
              {pending ? pendingLabel : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A manager chooses who handles the complaint. */
export function AssignGrievanceDialog({
  grievanceId,
  assignee,
  onClose,
}: {
  grievanceId: string;
  assignee: { id: string; name: string } | null;
  onClose: () => void;
}) {
  const refresh = useGrievanceRefresh(grievanceId);
  const [memberId, setMemberId] = useState<string | null>(assignee?.id ?? null);
  const [error, setError] = useLiveErrors<string | undefined>(undefined, errorNow, [memberId]);
  const assign = useMutation({
    mutationFn: (chosen: string) => assignGrievance(grievanceId, chosen),
    onSuccess: async () => {
      toast.success('Complaint assigned');
      await refresh();
      onClose();
    },
  });

  /** The check on what is on screen now. */
  function errorNow(): string | undefined {
    return memberId ? undefined : 'Choose a person by name.';
  }

  return (
    <ActionDialog
      title="Who handles this complaint"
      description="They see it on their list and can add steps. A manager changes its status."
      submitLabel="Assign"
      pendingLabel="Assigning"
      pending={assign.isPending}
      failure={
        assign.isError
          ? complianceFailureMessage(assign.error, 'Could not assign the complaint. Try again.')
          : null
      }
      onSubmit={() => {
        setError(errorNow());
        if (!memberId) return;
        if (memberId === assignee?.id) {
          onClose();
          return;
        }
        assign.mutate(memberId);
      }}
      onClose={onClose}
    >
      <Field label="Person" error={error}>
        <MemberPicker
          value={memberId}
          onChange={setMemberId}
          {...(assignee ? { selectedLabel: assignee.name } : {})}
        />
      </Field>
    </ActionDialog>
  );
}

const STATUS_TEXT = {
  in_progress: {
    title: 'Mark as in progress',
    description: 'Say what is being done, if you like. It is added to the steps.',
    submit: 'Mark in progress',
    pending: 'Saving',
    done: 'Marked in progress',
  },
  closed: {
    title: 'Close this complaint',
    description:
      'Closing is final: no more steps can be added. Use it when the complaint is withdrawn, or after it is resolved and nothing more is needed.',
    submit: 'Close complaint',
    pending: 'Closing',
    done: 'Complaint closed',
  },
} as const;

/** Moves a complaint to in progress or closed, with an optional note. */
export function GrievanceStatusDialog({
  grievanceId,
  to,
  onClose,
}: {
  grievanceId: string;
  to: 'in_progress' | 'closed';
  onClose: () => void;
}) {
  const refresh = useGrievanceRefresh(grievanceId);
  const text = STATUS_TEXT[to];
  const [note, setNote] = useState('');
  const [error, setError] = useLiveErrors<string | undefined>(undefined, errorNow, [note]);
  const move = useMutation({
    mutationFn: () =>
      changeGrievanceStatus(grievanceId, {
        status: to,
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    onSuccess: async () => {
      toast.success(text.done);
      await refresh();
      onClose();
    },
    onError: () => void refresh(),
  });
  /** The check on what is on screen now. */
  function errorNow(): string | undefined {
    return noteError(note, false);
  }

  return (
    <ActionDialog
      title={text.title}
      description={text.description}
      submitLabel={text.submit}
      pendingLabel={text.pending}
      pending={move.isPending}
      failure={
        move.isError
          ? complianceFailureMessage(move.error, 'Could not change the status. Try again.')
          : null
      }
      onSubmit={() => {
        const problem = errorNow();
        setError(problem);
        if (!problem) move.mutate();
      }}
      onClose={onClose}
    >
      <Field label="Note" aside="Optional" error={error}>
        <Textarea
          placeholder="Anything colleagues should know"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </Field>
    </ActionDialog>
  );
}

/** Records how the complaint was resolved and when. */
export function ResolveGrievanceDialog({
  grievanceId,
  receivedOn,
  onClose,
}: {
  grievanceId: string;
  receivedOn: string;
  onClose: () => void;
}) {
  const refresh = useGrievanceRefresh(grievanceId);
  const [resolution, setResolution] = useState('');
  const [resolvedOn, setResolvedOn] = useState(todayIso());
  const [errors, setErrors] = useLiveErrors<{ resolution?: string; resolvedOn?: string }>(
    {},
    errorsNow,
    [resolution, resolvedOn],
  );
  const resolve = useMutation({
    mutationFn: () => resolveGrievance(grievanceId, { resolution: resolution.trim(), resolvedOn }),
    onSuccess: async () => {
      toast.success('Complaint resolved');
      await refresh();
      onClose();
    },
    onError: () => void refresh(),
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): { resolution?: string; resolvedOn?: string } {
    const next: { resolution?: string; resolvedOn?: string } = {};
    const problem = noteError(resolution, true);
    if (problem) next.resolution = problem;
    if (!resolvedOn || resolvedOn > todayIso() || resolvedOn < receivedOn) {
      next.resolvedOn = 'Choose a day from when it was received up to today.';
    }
    return next;
  }

  return (
    <ActionDialog
      title="Resolve this complaint"
      description="Say what was done and what the person was told. It is kept with the complaint."
      submitLabel="Resolve"
      pendingLabel="Resolving"
      pending={resolve.isPending}
      failure={
        resolve.isError
          ? complianceFailureMessage(resolve.error, 'Could not resolve the complaint. Try again.')
          : null
      }
      onSubmit={() => {
        const next = errorsNow();
        setErrors(next);
        if (Object.keys(next).length === 0) resolve.mutate();
      }}
      onClose={onClose}
    >
      <Field label="Resolution" error={errors.resolution}>
        <Textarea
          placeholder="What was done, and what the person was told"
          value={resolution}
          onChange={(event) => setResolution(event.target.value)}
        />
      </Field>
      <Field label="Resolved on" error={errors.resolvedOn}>
        <DatePicker value={resolvedOn} onChange={setResolvedOn} min={receivedOn} max={todayIso()} />
      </Field>
    </ActionDialog>
  );
}

/** Adds a step. Steps are kept as written: they are never changed or removed. */
export function AddStepForm({ grievanceId }: { grievanceId: string }) {
  const refresh = useGrievanceRefresh(grievanceId);
  const [text, setText] = useState('');
  const [error, setError] = useLiveErrors<string | undefined>(undefined, errorNow, [text]);
  const add = useMutation({
    mutationFn: () => addGrievanceStep(grievanceId, text.trim()),
    onSuccess: async () => {
      toast.success('Step added');
      setText('');
      await refresh();
    },
  });

  /** The check on what is on screen now. */
  function errorNow(): string | undefined {
    return noteError(text, true);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = errorNow();
    setError(problem);
    if (!problem) add.mutate();
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-3">
      <Field
        label="Add a step"
        hint="What was done, said or decided. Steps cannot be changed later."
        error={error}
      >
        <Textarea
          placeholder="For example: called the student and agreed a meeting"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </Field>
      {add.isError ? (
        <FormMessage>
          {complianceFailureMessage(add.error, 'Could not add the step. Try again.')}
        </FormMessage>
      ) : null}
      <div>
        <Button type="submit" size="sm" pending={add.isPending}>
          {add.isPending ? 'Adding' : 'Add step'}
        </Button>
      </div>
    </form>
  );
}
