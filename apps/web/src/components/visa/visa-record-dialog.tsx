import {
  ShortTextSchema,
  UpdateVisaCaseBodySchema,
  VisaReferenceSchema,
  type UpdateVisaCaseBody,
  type VisaCase,
} from '@aos/shared';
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
import { useState, type ReactNode, type SubmitEvent } from 'react';
import { updateVisaCase } from '@/lib/visa-actions';
import { visaFailureMessage } from '@/lib/visa-errors';
import { useVisaRefresh } from './use-visa-refresh';

/** The records a person keeps on a visa case, each with its own form. */
export type VisaRecord = 'coe' | 'oshc' | 'healthExamination' | 'biometrics';

const PAST_PRESETS: readonly DatePreset[] = [
  { label: 'Today', days: 0 },
  { label: 'Yesterday', days: -1 },
];
const PAST_DATE_ERROR = 'Choose a day on or before today.';
const REFERENCE_ERROR = 'Write it as the document shows it, in under 60 characters.';

interface Draft {
  coeNumber: string;
  courseStartsOn: string;
  courseEndsOn: string;
  oshcProvider: string;
  oshcStartsOn: string;
  oshcEndsOn: string;
  examinedOn: string;
  healthReference: string;
  biometricsOn: string;
}

type Errors = Partial<Record<keyof Draft, string>>;

function draftOf(visaCase: VisaCase): Draft {
  return {
    coeNumber: visaCase.coe?.number ?? '',
    courseStartsOn: visaCase.coe?.courseStartsOn ?? '',
    courseEndsOn: visaCase.coe?.courseEndsOn ?? '',
    oshcProvider: visaCase.oshc?.providerName ?? '',
    oshcStartsOn: visaCase.oshc?.startsOn ?? '',
    oshcEndsOn: visaCase.oshc?.endsOn ?? '',
    // Sealed: never sent to the screen unasked, so the form starts empty and replaces it.
    examinedOn: '',
    healthReference: '',
    biometricsOn: visaCase.biometricsOn ?? '',
  };
}

function rangeErrors(
  starts: string,
  ends: string,
  keys: { starts: keyof Draft; ends: keyof Draft },
  endsBeforeText: string,
): Errors {
  if (!starts) return { [keys.starts]: 'Choose the start date.' };
  if (!ends) return { [keys.ends]: 'Choose the end date.' };
  if (ends < starts) return { [keys.ends]: endsBeforeText };
  return {};
}

function errorsOf(record: VisaRecord, draft: Draft, today: string): Errors {
  switch (record) {
    case 'coe':
      return {
        ...(VisaReferenceSchema.safeParse(draft.coeNumber).success
          ? {}
          : { coeNumber: REFERENCE_ERROR }),
        ...rangeErrors(
          draft.courseStartsOn,
          draft.courseEndsOn,
          { starts: 'courseStartsOn', ends: 'courseEndsOn' },
          'The course cannot end before it starts.',
        ),
      };
    case 'oshc':
      return {
        ...(ShortTextSchema.safeParse(draft.oshcProvider).success
          ? {}
          : { oshcProvider: 'Write the insurer’s name.' }),
        ...rangeErrors(
          draft.oshcStartsOn,
          draft.oshcEndsOn,
          { starts: 'oshcStartsOn', ends: 'oshcEndsOn' },
          'The policy cannot end before it starts.',
        ),
      };
    case 'healthExamination':
      return {
        ...(!draft.examinedOn || draft.examinedOn > today ? { examinedOn: PAST_DATE_ERROR } : {}),
        ...(VisaReferenceSchema.safeParse(draft.healthReference).success
          ? {}
          : { healthReference: REFERENCE_ERROR }),
      };
    case 'biometrics':
      return !draft.biometricsOn || draft.biometricsOn > today
        ? { biometricsOn: PAST_DATE_ERROR }
        : {};
  }
}

function bodyOf(record: VisaRecord, draft: Draft): UpdateVisaCaseBody | null {
  const candidate =
    record === 'coe'
      ? {
          coe: {
            number: draft.coeNumber,
            courseStartsOn: draft.courseStartsOn,
            courseEndsOn: draft.courseEndsOn,
          },
        }
      : record === 'oshc'
        ? {
            oshc: {
              providerName: draft.oshcProvider,
              startsOn: draft.oshcStartsOn,
              endsOn: draft.oshcEndsOn,
            },
          }
        : record === 'healthExamination'
          ? {
              healthExamination: { examinedOn: draft.examinedOn, reference: draft.healthReference },
            }
          : { biometricsOn: draft.biometricsOn };
  const parsed = UpdateVisaCaseBodySchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

const TEXT: Record<VisaRecord, { title: string; description: string; done: string }> = {
  coe: {
    title: 'Record the CoE',
    description: 'As the Confirmation of Enrolment shows it.',
    done: 'CoE recorded',
  },
  oshc: {
    title: 'Record OSHC',
    description: 'The Overseas Student Health Cover insurer and the policy dates.',
    done: 'OSHC recorded',
  },
  healthExamination: {
    title: 'Record the health examination',
    description:
      'The examination date and its reference. Both are stored sealed and read only through a logged reveal. Saving replaces what was recorded.',
    done: 'Health examination recorded',
  },
  biometrics: {
    title: 'Record biometrics',
    description: 'The day the student gave their biometrics.',
    done: 'Biometrics recorded',
  },
};

/** Records or corrects one of the case's records. After sign-off a record can be corrected, not cleared. */
export function VisaRecordDialog({
  visaCase,
  record,
  onClose,
}: {
  visaCase: VisaCase;
  record: VisaRecord;
  onClose: () => void;
}) {
  const refresh = useVisaRefresh();
  const today = todayIso();
  const [draft, setDraft] = useState(() => draftOf(visaCase));
  const [errors, setErrors] = useLiveErrors<Errors>({}, errorsNow, [draft]);
  const save = useMutation({
    mutationFn: (body: UpdateVisaCaseBody) => updateVisaCase(visaCase.id, body),
    onSuccess: async () => {
      toast.success(TEXT[record].done);
      await refresh({ visaCaseId: visaCase.id, studentId: visaCase.student.id });
      onClose();
    },
  });
  const change = (next: Partial<Draft>) => setDraft((previous) => ({ ...previous, ...next }));

  /** The form's checks on what is on screen now. */
  function errorsNow(): Errors {
    return errorsOf(record, draft, today);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorsNow();
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const body = bodyOf(record, draft);
    if (body) save.mutate(body);
    else setErrors({ coeNumber: REFERENCE_ERROR });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{TEXT[record].title}</DialogTitle>
            <DialogDescription>{TEXT[record].description}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <RecordFields
              record={record}
              draft={draft}
              errors={errors}
              today={today}
              onChange={change}
            />
          </div>
          {save.isError ? (
            <FormMessage>
              {visaFailureMessage(save.error, 'Could not save. Try again.')}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={save.isPending}>
              {save.isPending ? 'Saving' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DateRange({
  startLabel,
  endLabel,
  starts,
  ends,
  startError,
  endError,
  onStarts,
  onEnds,
}: {
  startLabel: string;
  endLabel: string;
  starts: string;
  ends: string;
  startError: string | undefined;
  endError: string | undefined;
  onStarts: (iso: string) => void;
  onEnds: (iso: string) => void;
}) {
  return (
    <div className="grid items-start gap-4 sm:grid-cols-2">
      <Field label={startLabel} error={startError}>
        <DatePicker value={starts} onChange={onStarts} />
      </Field>
      <Field label={endLabel} error={endError}>
        <DatePicker value={ends} onChange={onEnds} {...(starts ? { min: starts } : {})} />
      </Field>
    </div>
  );
}

function RecordFields({
  record,
  draft,
  errors,
  today,
  onChange,
}: {
  record: VisaRecord;
  draft: Draft;
  errors: Errors;
  today: string;
  onChange: (next: Partial<Draft>) => void;
}): ReactNode {
  switch (record) {
    case 'coe':
      return (
        <>
          <Field label="CoE number" error={errors.coeNumber}>
            <Input
              placeholder="Number on the CoE"
              autoComplete="off"
              value={draft.coeNumber}
              onChange={(event) => onChange({ coeNumber: event.target.value })}
            />
          </Field>
          <DateRange
            startLabel="Course starts"
            endLabel="Course ends"
            starts={draft.courseStartsOn}
            ends={draft.courseEndsOn}
            startError={errors.courseStartsOn}
            endError={errors.courseEndsOn}
            onStarts={(courseStartsOn) => onChange({ courseStartsOn })}
            onEnds={(courseEndsOn) => onChange({ courseEndsOn })}
          />
        </>
      );
    case 'oshc':
      return (
        <>
          <Field label="Insurer" error={errors.oshcProvider}>
            <Input
              placeholder="Name of the insurer"
              autoComplete="off"
              value={draft.oshcProvider}
              onChange={(event) => onChange({ oshcProvider: event.target.value })}
            />
          </Field>
          <DateRange
            startLabel="Policy starts"
            endLabel="Policy ends"
            starts={draft.oshcStartsOn}
            ends={draft.oshcEndsOn}
            startError={errors.oshcStartsOn}
            endError={errors.oshcEndsOn}
            onStarts={(oshcStartsOn) => onChange({ oshcStartsOn })}
            onEnds={(oshcEndsOn) => onChange({ oshcEndsOn })}
          />
        </>
      );
    case 'healthExamination':
      return (
        <>
          <Field label="Examined on" error={errors.examinedOn}>
            <DatePicker
              value={draft.examinedOn}
              onChange={(examinedOn) => onChange({ examinedOn })}
              max={today}
              presets={PAST_PRESETS}
            />
          </Field>
          <Field
            label="Health examination reference"
            hint="As the clinic or ImmiAccount gave it."
            error={errors.healthReference}
          >
            <Input
              placeholder="Reference from the clinic"
              autoComplete="off"
              value={draft.healthReference}
              onChange={(event) => onChange({ healthReference: event.target.value })}
            />
          </Field>
        </>
      );
    case 'biometrics':
      return (
        <Field label="Biometrics given on" error={errors.biometricsOn}>
          <DatePicker
            value={draft.biometricsOn}
            onChange={(biometricsOn) => onChange({ biometricsOn })}
            max={today}
            presets={PAST_PRESETS}
          />
        </Field>
      );
  }
}
