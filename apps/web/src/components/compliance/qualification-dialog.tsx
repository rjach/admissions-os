import { type QualificationBody, type QualificationKind } from '@aos/shared';
import {
  Button,
  ConfirmDialog,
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
  SegmentedControl,
  todayIso,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import {
  addQualification,
  removeQualification,
  updateQualification,
} from '@/lib/compliance-actions';
import { complianceKeys } from '@/lib/compliance-api';
import { complianceFailureMessage } from '@/lib/compliance-errors';
import { memberKeys } from '@/lib/members-api';

const LONG_TEXT_MAX = 200;
const MIN_YEAR = 1950;
const YEAR_PATTERN = /^\d{4}$/;

const KIND_OPTIONS = [
  { value: 'degree', label: 'Degree' },
  { value: 'training', label: 'Counselling training' },
] as const satisfies readonly { value: QualificationKind; label: string }[];

export interface Qualification {
  id: string;
  kind: QualificationKind;
  name: string;
  institution: string | null;
  provider: string | null;
  year: number | null;
  completedOn: string | null;
}

interface Draft {
  kind: QualificationKind;
  name: string;
  /** The institution of a degree, or the provider of a training. */
  from: string;
  yearText: string;
  completedOn: string;
}

interface Errors {
  name?: string;
  from?: string;
  year?: string;
  completedOn?: string;
}

function draftOf(qualification: Qualification | null): Draft {
  return {
    kind: qualification?.kind ?? 'degree',
    name: qualification?.name ?? '',
    from: qualification?.institution ?? qualification?.provider ?? '',
    yearText: qualification?.year ? String(qualification.year) : '',
    completedOn: qualification?.completedOn ?? '',
  };
}

/**
 * What is wrong with a qualification draft.
 *
 * @param today - `YYYY-MM-DD`; a degree year or a training date cannot be after it
 */
export function qualificationErrorsOf(draft: Draft, today: string): Errors {
  const errors: Errors = {};
  const name = draft.name.trim();
  if (!name) errors.name = draft.kind === 'degree' ? 'Write the degree.' : 'Write the training.';
  else if (name.length > LONG_TEXT_MAX) errors.name = 'Keep the name shorter.';
  const from = draft.from.trim();
  if (!from) {
    errors.from = draft.kind === 'degree' ? 'Write the institution.' : 'Write the provider.';
  } else if (from.length > LONG_TEXT_MAX) errors.from = 'Keep this shorter.';
  if (draft.kind === 'degree') {
    const year = Number(draft.yearText);
    const thisYear = Number(today.slice(0, 4));
    if (!YEAR_PATTERN.test(draft.yearText) || year < MIN_YEAR || year > thisYear) {
      errors.year = 'Write the year it was awarded, such as 2018.';
    }
  } else if (!draft.completedOn || draft.completedOn > today) {
    errors.completedOn = 'Choose the day the training was completed.';
  }
  return errors;
}

function bodyOf(draft: Draft): QualificationBody {
  if (draft.kind === 'degree') {
    return {
      kind: 'degree',
      name: draft.name.trim(),
      institution: draft.from.trim(),
      year: Number(draft.yearText),
    };
  }
  return {
    kind: 'training',
    name: draft.name.trim(),
    provider: draft.from.trim(),
    completedOn: draft.completedOn,
  };
}

/** Refreshes the register, the board's flag and the counsellor picker's note. */
function useStaffRefresh() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [complianceKeys.staff(), complianceKeys.board(), memberKeys.directory()].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
}

/** Adds a degree or counselling training for a colleague, or changes one. */
export function QualificationDialog({
  member,
  qualification,
  onClose,
}: {
  member: { id: string; name: string };
  qualification: Qualification | null;
  onClose: () => void;
}) {
  const refresh = useStaffRefresh();
  const [draft, setDraft] = useState<Draft>(draftOf(qualification));
  const [errors, setErrors] = useLiveErrors<Errors>({}, errorsNow, [draft]);
  const save = useMutation({
    mutationFn: (body: QualificationBody) =>
      qualification
        ? updateQualification(qualification.id, body)
        : addQualification(member.id, body),
    onSuccess: async () => {
      toast.success(qualification ? 'Record changed' : 'Record added');
      await refresh();
      onClose();
    },
  });
  const set = (next: Partial<Draft>) => setDraft((previous) => ({ ...previous, ...next }));

  /** The form's checks on what is on screen now. */
  function errorsNow(): Errors {
    return qualificationErrorsOf(draft, todayIso());
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorsNow();
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    save.mutate(bodyOf(draft));
  }

  const degree = draft.kind === 'degree';
  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>
              {qualification
                ? `Change a record of ${member.name}`
                : `Add a record for ${member.name}`}
            </DialogTitle>
            <DialogDescription>
              A degree, or a counselling training, as written on the certificate. Upload the
              certificate after saving.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            {qualification ? null : (
              <Field label="Kind">
                <SegmentedControl
                  value={draft.kind}
                  onChange={(kind) => set({ kind })}
                  options={KIND_OPTIONS}
                />
              </Field>
            )}
            <Field label={degree ? 'Degree' : 'Training'} error={errors.name}>
              <Input
                placeholder={
                  degree ? 'For example: Master of Education' : 'For example: Counsellor training'
                }
                autoComplete="off"
                value={draft.name}
                onChange={(event) => set({ name: event.target.value })}
              />
            </Field>
            <Field label={degree ? 'Institution' : 'Provider'} error={errors.from}>
              <Input
                placeholder={degree ? 'University or college' : 'Who ran the training'}
                autoComplete="off"
                value={draft.from}
                onChange={(event) => set({ from: event.target.value })}
              />
            </Field>
            {degree ? (
              <Field label="Year awarded" error={errors.year}>
                <Input
                  placeholder="2019"
                  inputMode="numeric"
                  autoComplete="off"
                  className="tabular"
                  maxLength={4}
                  value={draft.yearText}
                  onChange={(event) => set({ yearText: event.target.value.trim() })}
                />
              </Field>
            ) : (
              <Field label="Completed on (AD)" error={errors.completedOn}>
                <DatePicker
                  value={draft.completedOn}
                  onChange={(completedOn) => set({ completedOn })}
                  max={todayIso()}
                />
              </Field>
            )}
          </div>
          {save.isError ? (
            <FormMessage>
              {complianceFailureMessage(save.error, 'Could not save the record. Try again.')}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={save.isPending}>
              {save.isPending ? 'Saving' : qualification ? 'Save changes' : 'Add record'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Removes a record after asking. The audit log keeps that it existed. */
export function RemoveQualificationDialog({
  member,
  qualification,
  onClose,
}: {
  member: { name: string };
  qualification: Qualification;
  onClose: () => void;
}) {
  const refresh = useStaffRefresh();
  const remove = useMutation({
    mutationFn: () => removeQualification(qualification.id),
    onSuccess: async () => {
      toast.success('Record removed');
      await refresh();
      onClose();
    },
    onError: (error) =>
      toast.error(complianceFailureMessage(error, 'Could not remove the record. Try again.')),
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !remove.isPending && onClose()}
      title={`Remove ${qualification.name}?`}
      description={`It leaves the staff register of ${member.name}. The audit log keeps a note that it was removed.`}
      confirmLabel="Remove record"
      pendingLabel="Removing"
      tone="destructive"
      pending={remove.isPending}
      onConfirm={() => remove.mutate()}
    />
  );
}
