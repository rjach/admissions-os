import { PORTAL_TEXT_MAX_LENGTH, PortalTextSchema, type DataRequest } from '@aos/shared';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FormMessage,
  SegmentedControl,
  Textarea,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { ApiError } from '@/lib/api-client';
import { portalKeys } from '@/lib/portal-api';
import { decideDataRequest } from '@/lib/portal-actions';
import {
  DATA_REQUEST_DECISION_NOTE,
  DATA_REQUEST_KIND_LABELS,
  DELETION_DECISION_WARNING,
} from '@/lib/portal-labels';
import { failureSentence } from '@/lib/restricted-errors';

type Decision = 'done' | 'declined';

const DECISION_OPTIONS = [
  { value: 'done', label: 'Done' },
  { value: 'declined', label: 'Declined' },
] as const;

const NOTE_HINTS: Record<Decision, string> = {
  done: 'What you did, in words the student understands. They read this in the portal.',
  declined: 'Why, in words the student understands. They read this in the portal.',
};

function failureText(error: unknown): string {
  if (error instanceof ApiError && error.issues?.some((issue) => issue.path === 'body.note')) {
    return 'The note uses wording we never send to a student: a promised outcome, a prediction, or a judgement on whether a document or a person is genuine.';
  }
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'Someone decided this request while you were looking. The list has been refreshed.';
  }
  return failureSentence(error, 'Could not record the decision. Try again.');
}

/** The owner records a decision on a correction or deletion request. Decided once. */
export function DecideDataRequestDialog({
  request,
  onClose,
}: {
  request: DataRequest;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [decision, setDecision] = useState<Decision>('done');
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useLiveErrors<string | undefined>(undefined, noteErrorNow, [
    note,
  ]);
  const refresh = () => queryClient.invalidateQueries({ queryKey: portalKeys.dataRequests() });
  const decide = useMutation({
    mutationFn: () => decideDataRequest(request.id, { status: decision, note: note.trim() }),
    onSuccess: async () => {
      toast.success('Decision recorded');
      await refresh();
      onClose();
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.code === 'conflict') await refresh();
    },
  });

  /** The check on what is on screen now. */
  function noteErrorNow(): string | undefined {
    if (!PortalTextSchema.safeParse(note).success)
      return note.trim()
        ? `Keep the note under ${String(PORTAL_TEXT_MAX_LENGTH)} characters.`
        : 'Write a note for the student.';
    return undefined;
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = noteErrorNow();
    setNoteError(next);
    if (next) return;
    decide.mutate();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !decide.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{`Decide: ${DATA_REQUEST_KIND_LABELS[request.kind]}`}</DialogTitle>
            <DialogDescription>{DATA_REQUEST_DECISION_NOTE}</DialogDescription>
          </DialogHeader>
          {request.kind === 'deletion' ? (
            <p role="note" className="bg-warning/12 flex gap-2.5 rounded-md px-3 py-2 text-[13px]">
              <TriangleAlert aria-hidden="true" className="text-warning mt-0.5 size-4 shrink-0" />
              <span>{DELETION_DECISION_WARNING}</span>
            </p>
          ) : null}
          <div className="bg-muted grid gap-1 rounded-md px-3 py-2">
            <span className="text-muted-foreground text-xs">The student wrote</span>
            <p className="relative max-h-40 overflow-y-auto text-[13px] break-words whitespace-pre-wrap">
              {request.details}
            </p>
          </div>
          <SegmentedControl
            aria-label="Decision"
            value={decision}
            onChange={setDecision}
            options={DECISION_OPTIONS}
          />
          <Field label="Note to the student" hint={NOTE_HINTS[decision]} error={noteError}>
            <Textarea
              placeholder="Write a short note the student reads"
              value={note}
              maxLength={PORTAL_TEXT_MAX_LENGTH}
              onChange={(event) => setNote(event.target.value)}
            />
          </Field>
          {decide.isError ? <FormMessage>{failureText(decide.error)}</FormMessage> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={decide.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={decide.isPending}>
              {decide.isPending ? 'Recording' : 'Record decision'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
