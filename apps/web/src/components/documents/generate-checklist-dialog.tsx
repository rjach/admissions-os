import { GenerateChecklistBodySchema, type GenerateChecklistBody } from '@aos/shared';
import {
  Button,
  CheckboxGroup,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldGroup,
  FormMessage,
  Input,
  SegmentedControl,
  Select,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { Eye } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { generateChecklist, revealChecklistFacts } from '@/lib/documents-actions';
import { documentFailureMessage } from '@/lib/document-errors';
import {
  FACT_LABELS,
  FUNDING_ROUTE_LABELS,
  INCOME_SOURCE_LABELS,
  MARITAL_STATUS_LABELS,
  PROVIDER_TYPE_LABELS,
  type FactName,
} from '@/lib/document-labels';

type Facts = GenerateChecklistBody['facts'];

const NOT_RECORDED = 'not_recorded';
const YES = 'yes';
const NO = 'no';
type Answer = typeof NOT_RECORDED | typeof YES | typeof NO;
const COUNT_PATTERN = /^\d{1,3}$/;
/** FieldGroup puts its title beside the fields on wide screens; a dialog is too narrow for that. */
const ONE_COLUMN = 'md:grid-cols-1';

type ChoiceFact = 'funding.route' | 'marital_status' | 'provider.type';
type CountFact = 'sponsors.count' | 'dependants.count' | 'age.years' | 'study_gap.months';
type YesNoFact =
  | 'employment.has_history'
  | 'visa_history.prior_refusal'
  | 'education.bachelor_completed'
  | 'education.foreign_qualification'
  | 'offer.received';

const CHOICES: Record<ChoiceFact, Record<string, string>> = {
  'funding.route': FUNDING_ROUTE_LABELS,
  marital_status: MARITAL_STATUS_LABELS,
  'provider.type': PROVIDER_TYPE_LABELS,
};

const ANSWER_OPTIONS = [
  { value: NOT_RECORDED, label: 'Not recorded' },
  { value: YES, label: 'Yes' },
  { value: NO, label: 'No' },
] as const;

const INCOME_OPTIONS = Object.entries(INCOME_SOURCE_LABELS).map(([value, label]) => ({
  value,
  label,
}));

/** The form's own shape: every fact as text, so "not recorded" is a value like any other. */
interface Draft {
  choices: Record<ChoiceFact, string>;
  counts: Record<CountFact, string>;
  answers: Record<YesNoFact, Answer>;
  incomeSources: string[];
}

function emptyDraft(): Draft {
  return {
    choices: {
      'funding.route': NOT_RECORDED,
      marital_status: NOT_RECORDED,
      'provider.type': NOT_RECORDED,
    },
    counts: {
      'sponsors.count': '',
      'dependants.count': '',
      'age.years': '',
      'study_gap.months': '',
    },
    answers: {
      'employment.has_history': NOT_RECORDED,
      'visa_history.prior_refusal': NOT_RECORDED,
      'education.bachelor_completed': NOT_RECORDED,
      'education.foreign_qualification': NOT_RECORDED,
      'offer.received': NOT_RECORDED,
    },
    incomeSources: [],
  };
}

function draftOf(facts: Facts): Draft {
  const draft = emptyDraft();
  for (const name of Object.keys(draft.choices) as ChoiceFact[]) {
    draft.choices[name] = facts[name] ?? NOT_RECORDED;
  }
  for (const name of Object.keys(draft.counts) as CountFact[]) {
    const value = facts[name];
    draft.counts[name] = value === undefined ? '' : String(value);
  }
  for (const name of Object.keys(draft.answers) as YesNoFact[]) {
    const value = facts[name];
    draft.answers[name] = value === undefined ? NOT_RECORDED : value ? YES : NO;
  }
  draft.incomeSources = [...(facts['sponsors.income_sources'] ?? [])];
  return draft;
}

type CountErrors = Partial<Record<CountFact, string>>;

function countErrorsOf(draft: Draft): CountErrors {
  const errors: CountErrors = {};
  for (const [name, value] of Object.entries(draft.counts) as [CountFact, string][]) {
    if (value.trim() && !COUNT_PATTERN.test(value.trim()))
      errors[name] = 'Write a whole number, such as 2.';
  }
  return errors;
}

/** Turns the form into the API body. Parsed, not cast: a value the schema refuses never leaves. */
function bodyOf(draft: Draft): GenerateChecklistBody | null {
  const facts: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(draft.choices)) {
    if (value !== NOT_RECORDED) facts[name] = value;
  }
  for (const [name, value] of Object.entries(draft.counts)) {
    if (value.trim()) facts[name] = Number(value.trim());
  }
  for (const [name, value] of Object.entries(draft.answers)) {
    if (value !== NOT_RECORDED) facts[name] = value === YES;
  }
  if (draft.incomeSources.length > 0) facts['sponsors.income_sources'] = draft.incomeSources;
  const parsed = GenerateChecklistBodySchema.safeParse({ facts });
  return parsed.success ? parsed.data : null;
}

/**
 * Builds or rebuilds a student's checklist from the country packs and the
 * facts recorded here. The facts behind an earlier build are hidden until
 * someone asks to see them, because they include a prior visa refusal; that
 * request is recorded on the timeline.
 */
export default function GenerateChecklistDialog({
  studentId,
  hasRecordedFacts,
  isRebuild,
  onClose,
  onChanged,
}: {
  studentId: string;
  hasRecordedFacts: boolean;
  isRebuild: boolean;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<Draft | null>(hasRecordedFacts ? null : emptyDraft());
  const reveal = useMutation({
    mutationFn: () => revealChecklistFacts(studentId),
    onSuccess: (revealed) => setDraft(draftOf(revealed.facts)),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {draft ? (
          <FactsForm
            studentId={studentId}
            draft={draft}
            setDraft={setDraft}
            isRebuild={isRebuild}
            onClose={onClose}
            onChanged={onChanged}
          />
        ) : (
          <div className="grid gap-5">
            <DialogHeader>
              <DialogTitle>Rebuild the checklist</DialogTitle>
              <DialogDescription>
                The facts recorded last time are hidden because they include visa history. Showing
                them is recorded on the student’s timeline.
              </DialogDescription>
            </DialogHeader>
            {reveal.isError ? (
              <FormMessage>
                {documentFailureMessage(reveal.error, 'Could not show the facts. Try again.')}
              </FormMessage>
            ) : null}
            <DialogFooter>
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button pending={reveal.isPending} onClick={() => reveal.mutate()}>
                <Eye aria-hidden="true" />
                {reveal.isPending ? 'Showing' : 'Show the recorded facts'}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function FactsForm({
  studentId,
  draft,
  setDraft,
  isRebuild,
  onClose,
  onChanged,
}: {
  studentId: string;
  draft: Draft;
  setDraft: (update: (previous: Draft | null) => Draft | null) => void;
  isRebuild: boolean;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const [countErrors, setCountErrors] = useLiveErrors<CountErrors>({}, errorsNow, [draft]);
  const generate = useMutation({
    mutationFn: (body: GenerateChecklistBody) => generateChecklist(studentId, body),
    onSuccess: async () => {
      toast.success(isRebuild ? 'Checklist rebuilt' : 'Checklist built');
      await onChanged();
      onClose();
    },
  });
  const update = (change: (current: Draft) => Draft) =>
    setDraft((previous) => (previous ? change(previous) : previous));

  /** The form's checks on what is on screen now. */
  function errorsNow(): CountErrors {
    return countErrorsOf(draft);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = errorsNow();
    setCountErrors(errors);
    if (Object.keys(errors).length > 0) return;
    const body = bodyOf(draft);
    if (body) generate.mutate(body);
  }

  const choice = (name: ChoiceFact) => (
    <Field label={FACT_LABELS[name]}>
      <Select
        value={draft.choices[name]}
        onChange={(value) =>
          update((current) => ({ ...current, choices: { ...current.choices, [name]: value } }))
        }
        options={[
          { value: NOT_RECORDED, label: 'Not recorded' },
          ...Object.entries(CHOICES[name]).map(([value, label]) => ({ value, label })),
        ]}
      />
    </Field>
  );
  const count = (name: CountFact) => (
    <Field label={FACT_LABELS[name]} error={countErrors[name]}>
      <Input
        inputMode="numeric"
        autoComplete="off"
        placeholder="Not recorded"
        value={draft.counts[name]}
        onChange={(event) => {
          const value = event.target.value;
          update((current) => ({ ...current, counts: { ...current.counts, [name]: value } }));
        }}
      />
    </Field>
  );
  const answer = (name: YesNoFact) => (
    <Field label={FACT_LABELS[name]}>
      <SegmentedControl<Answer>
        // A label element cannot name a radio group, so the question is given here too.
        aria-label={FACT_LABELS[name]}
        value={draft.answers[name]}
        onChange={(value) =>
          update((current) => ({ ...current, answers: { ...current.answers, [name]: value } }))
        }
        options={ANSWER_OPTIONS}
        size="sm"
      />
    </Field>
  );
  const incomeLabel: FactName = 'sponsors.income_sources';

  return (
    <form noValidate onSubmit={submit} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>{isRebuild ? 'Rebuild the checklist' : 'Build the checklist'}</DialogTitle>
        <DialogDescription>
          The country packs decide which documents are needed from these facts. A fact left as not
          recorded leaves the documents that depend on it undecided. Uploaded files are always kept.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="gap-6">
        <FieldGroup title="Funding" className={ONE_COLUMN}>
          {choice('funding.route')}
          {count('sponsors.count')}
          <CheckboxGroup
            legend={FACT_LABELS[incomeLabel]}
            value={draft.incomeSources}
            onChange={(incomeSources) => update((current) => ({ ...current, incomeSources }))}
            options={INCOME_OPTIONS}
          />
        </FieldGroup>
        <FieldGroup title="Family" className={ONE_COLUMN}>
          {choice('marital_status')}
          {count('dependants.count')}
          {count('age.years')}
        </FieldGroup>
        <FieldGroup title="Study and work" className={ONE_COLUMN}>
          {answer('education.bachelor_completed')}
          {answer('education.foreign_qualification')}
          {count('study_gap.months')}
          {answer('employment.has_history')}
          {choice('provider.type')}
          {answer('offer.received')}
        </FieldGroup>
        <FieldGroup title="Visa history" className={ONE_COLUMN}>
          {answer('visa_history.prior_refusal')}
        </FieldGroup>
      </DialogBody>
      {generate.isError ? (
        <FormMessage>
          {documentFailureMessage(generate.error, 'Could not build the checklist. Try again.')}
        </FormMessage>
      ) : null}
      <DialogFooter>
        <Button variant="secondary" onClick={onClose} disabled={generate.isPending}>
          Cancel
        </Button>
        <Button type="submit" pending={generate.isPending}>
          {generate.isPending ? 'Building' : isRebuild ? 'Rebuild checklist' : 'Build checklist'}
        </Button>
      </DialogFooter>
    </form>
  );
}
