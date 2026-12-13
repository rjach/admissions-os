import {
  ChangeVisaStageBodySchema,
  VISA_REFUSAL_CATEGORIES,
  VisaReferenceSchema,
  type ChangeVisaStageBody,
  type VisaCase,
  type VisaRefusalCategory,
  type VisaStage,
} from '@aos/shared';
import {
  Button,
  CheckboxGroup,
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
  Textarea,
  todayIso,
  toast,
  type DatePreset,
  useLiveErrors,
} from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { useState, type ReactNode, type SubmitEvent } from 'react';
import { inSentence } from '@/lib/labels';
import { changeVisaStage } from '@/lib/visa-actions';
import { visaFailureMessage } from '@/lib/visa-errors';
import { REFUSAL_CATEGORY_LABELS } from '@/lib/visa-labels';
import { useVisaRefresh } from './use-visa-refresh';

/** Moves that record something with the stage, so they open a form instead of moving at once. */
export type VisaMoveWithInput = 'lodged' | 'further_information_requested' | 'granted' | 'refused';

const PAST_PRESETS: readonly DatePreset[] = [
  { label: 'Today', days: 0 },
  { label: 'Yesterday', days: -1 },
];
const DEADLINE_PRESETS: readonly DatePreset[] = [
  { label: 'In 7 days', days: 7 },
  { label: 'In 14 days', days: 14 },
  { label: 'In 28 days', days: 28 },
];

/**
 * Whether choosing this stage needs a form first. Lodged asks only the first
 * time: back from further information, the lodgement is already recorded.
 */
export function moveNeedsInput(visaCase: VisaCase, stage: string): stage is VisaMoveWithInput {
  if (stage === 'lodged') return visaCase.lodgement === null;
  return stage === 'further_information_requested' || stage === 'granted' || stage === 'refused';
}

/**
 * The body of a move that records nothing more than the stage, parsed by the
 * shared schema rather than cast.
 *
 * @throws Error for a stage that needs details; the stage menu sends those through VisaMoveDialog
 */
export function plainMove(stage: VisaStage): ChangeVisaStageBody {
  const parsed = ChangeVisaStageBodySchema.safeParse({ stage });
  if (!parsed.success) throw new Error(`Visa stage ${stage} needs details recorded with the move`);
  return parsed.data;
}

interface Draft {
  lodgedOn: string;
  reference: string;
  dueOn: string;
  grantedOn: string;
  visaExpiresOn: string;
  conditions: string;
  decidedOn: string;
  categories: VisaRefusalCategory[];
}

type Errors = Partial<Record<keyof Draft, string>>;

const EMPTY_DRAFT: Draft = {
  lodgedOn: '',
  reference: '',
  dueOn: '',
  grantedOn: '',
  visaExpiresOn: '',
  conditions: '',
  decidedOn: '',
  categories: [],
};

const PAST_DATE_ERROR = 'Choose a day on or before today.';

function errorsOf(stage: VisaMoveWithInput, draft: Draft, today: string): Errors {
  const errors: Errors = {};
  if (stage === 'lodged') {
    if (!draft.lodgedOn || draft.lodgedOn > today) errors.lodgedOn = PAST_DATE_ERROR;
    if (!VisaReferenceSchema.safeParse(draft.reference).success) {
      errors.reference = 'Write the reference as ImmiAccount shows it.';
    }
  }
  if (stage === 'further_information_requested' && !draft.dueOn) {
    errors.dueOn = 'Choose the day the reply is due.';
  }
  if (stage === 'granted') {
    if (!draft.grantedOn || draft.grantedOn > today) errors.grantedOn = PAST_DATE_ERROR;
    if (!draft.visaExpiresOn) errors.visaExpiresOn = 'Choose the day the visa expires.';
    else if (draft.grantedOn && draft.visaExpiresOn < draft.grantedOn) {
      errors.visaExpiresOn = 'The visa cannot expire before it was granted.';
    }
  }
  if (stage === 'refused') {
    if (!draft.decidedOn || draft.decidedOn > today) errors.decidedOn = PAST_DATE_ERROR;
    if (draft.categories.length === 0) errors.categories = 'Choose at least one category.';
  }
  return errors;
}

function bodyOf(stage: VisaMoveWithInput, draft: Draft): ChangeVisaStageBody | null {
  const candidate =
    stage === 'lodged'
      ? { stage, lodgement: { lodgedOn: draft.lodgedOn, reference: draft.reference } }
      : stage === 'further_information_requested'
        ? { stage, dueOn: draft.dueOn }
        : stage === 'granted'
          ? {
              stage,
              grantedOn: draft.grantedOn,
              visaExpiresOn: draft.visaExpiresOn,
              ...(draft.conditions.trim() ? { conditions: draft.conditions } : {}),
            }
          : { stage, decidedOn: draft.decidedOn, categories: draft.categories };
  const parsed = ChangeVisaStageBodySchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

const DESCRIPTIONS: Record<VisaMoveWithInput, string> = {
  lodged:
    'Record the lodgement made in ImmiAccount: the day it was lodged and the reference ImmiAccount gave. Admissions OS does not lodge anything.',
  further_information_requested:
    'Record the deadline in the request. A task to answer it is created for the case’s documentation officer, or the counsellor when there is none.',
  granted:
    'Record the decision as the grant notice states it. This closes the case and cannot be undone.',
  refused:
    'Record the decision date and the categories the refusal notice gives. This closes the case and cannot be undone. The categories are used only in your consultancy’s own totals.',
};

/**
 * The form for a stage move that records something: the lodgement, the
 * request-for-information deadline, the grant or the refusal.
 */
export function VisaMoveDialog({
  visaCase,
  stage,
  stageName,
  onClose,
}: {
  visaCase: VisaCase;
  stage: VisaMoveWithInput;
  stageName: string;
  onClose: () => void;
}) {
  const refresh = useVisaRefresh();
  const today = todayIso();
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [errors, setErrors] = useLiveErrors<Errors>({}, errorsNow, [draft]);
  const move = useMutation({
    mutationFn: (body: ChangeVisaStageBody) => changeVisaStage(visaCase.id, body),
    onSuccess: async () => {
      toast.success(`Moved to ${inSentence(stageName)}`);
      await refresh({ visaCaseId: visaCase.id, studentId: visaCase.student.id });
      onClose();
    },
  });
  const change = (next: Partial<Draft>) => setDraft((previous) => ({ ...previous, ...next }));

  /** The form's checks on what is on screen now. */
  function errorsNow(): Errors {
    return errorsOf(stage, draft, today);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorsNow();
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const body = bodyOf(stage, draft);
    if (body) move.mutate(body);
    else setErrors({ conditions: 'Keep the conditions shorter.' });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !move.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{`Move to ${inSentence(stageName)}`}</DialogTitle>
            <DialogDescription>{DESCRIPTIONS[stage]}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <MoveFields
              stage={stage}
              draft={draft}
              errors={errors}
              today={today}
              onChange={change}
            />
          </div>
          {move.isError ? (
            <FormMessage>
              {visaFailureMessage(move.error, 'Could not change the stage. Try again.')}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={move.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={move.isPending}>
              {move.isPending ? 'Moving' : `Move to ${inSentence(stageName)}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MoveFields({
  stage,
  draft,
  errors,
  today,
  onChange,
}: {
  stage: VisaMoveWithInput;
  draft: Draft;
  errors: Errors;
  today: string;
  onChange: (next: Partial<Draft>) => void;
}): ReactNode {
  switch (stage) {
    case 'lodged':
      return (
        <>
          <Field label="Lodged on" error={errors.lodgedOn}>
            <DatePicker
              value={draft.lodgedOn}
              onChange={(lodgedOn) => onChange({ lodgedOn })}
              max={today}
              presets={PAST_PRESETS}
            />
          </Field>
          <Field
            label="Lodgement reference"
            hint="As ImmiAccount shows it."
            error={errors.reference}
          >
            <Input
              placeholder="Reference in ImmiAccount"
              autoComplete="off"
              value={draft.reference}
              onChange={(event) => onChange({ reference: event.target.value })}
            />
          </Field>
        </>
      );
    case 'further_information_requested':
      return (
        <Field label="Reply due on" error={errors.dueOn}>
          <DatePicker
            value={draft.dueOn}
            onChange={(dueOn) => onChange({ dueOn })}
            min={today}
            presets={DEADLINE_PRESETS}
          />
        </Field>
      );
    case 'granted':
      return (
        <>
          <Field label="Granted on" error={errors.grantedOn}>
            <DatePicker
              value={draft.grantedOn}
              onChange={(grantedOn) => onChange({ grantedOn })}
              max={today}
              presets={PAST_PRESETS}
            />
          </Field>
          <Field label="Visa expires on" error={errors.visaExpiresOn}>
            <DatePicker
              value={draft.visaExpiresOn}
              onChange={(visaExpiresOn) => onChange({ visaExpiresOn })}
              {...(draft.grantedOn ? { min: draft.grantedOn } : {})}
            />
          </Field>
          <Field
            label="Conditions"
            hint="Optional. As the grant notice lists them."
            error={errors.conditions}
          >
            <Textarea
              placeholder="One condition per line"
              rows={3}
              value={draft.conditions}
              onChange={(event) => onChange({ conditions: event.target.value })}
            />
          </Field>
        </>
      );
    case 'refused':
      return (
        <>
          <Field label="Decided on" error={errors.decidedOn}>
            <DatePicker
              value={draft.decidedOn}
              onChange={(decidedOn) => onChange({ decidedOn })}
              max={today}
              presets={PAST_PRESETS}
            />
          </Field>
          <CheckboxGroup<VisaRefusalCategory>
            legend="Refusal categories"
            options={VISA_REFUSAL_CATEGORIES.map((category) => ({
              value: category,
              label: REFUSAL_CATEGORY_LABELS[category],
            }))}
            value={draft.categories}
            onChange={(categories) => onChange({ categories })}
            error={errors.categories}
          />
        </>
      );
  }
}
