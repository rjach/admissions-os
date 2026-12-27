import { DEPOSIT_FORMS, type DepositForm } from '@aos/shared';
import {
  FIELD_EXAMPLES,
  addDays,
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
  SegmentedControl,
  Switch,
  todayIso,
  toast,
  type DatePreset,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode, type SubmitEvent } from 'react';
import {
  recordDeposit,
  recordLicence,
  updateDeposit,
  updateLicence,
  type RecordDepositBody,
  type RecordLicenceBody,
} from '@/lib/compliance-actions';
import { complianceKeys } from '@/lib/compliance-api';
import { complianceFailureMessage } from '@/lib/compliance-errors';
import { DEPOSIT_FORM_LABELS } from '@/lib/compliance-labels';
import { minorToDecimalText, parseMoneyToMinor } from '@/lib/money';

const TEXT_MAX = 120;

const PAST_PRESETS: readonly DatePreset[] = [
  { label: 'Today', days: 0 },
  { label: 'Yesterday', days: -1 },
];
/** A convenience only: the expiry is whatever is written on the paper. */
const EXPIRY_PRESETS: readonly DatePreset[] = [{ label: 'In 1 year', months: 12 }];
const LONG_TEXT_MAX = 200;

interface Licence {
  id: string;
  number: string;
  issuingBody: string;
  issuedOn: string;
  expiresOn: string;
}

interface Deposit {
  id: string;
  form: DepositForm;
  bank: string;
  reference: string;
  amountMinor: number;
  depositedOn: string;
  expiresOn: string | null;
}

/** Refreshes what a licence or deposit change moves: the offices, that office's history, the board. */
function useOfficeRefresh(branchId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [
        complianceKeys.offices(),
        complianceKeys.licenceHistory(branchId),
        complianceKeys.depositHistory(branchId),
        complianceKeys.board(),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}

function textError(value: string, label: string, max: number): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return `Write the ${label}.`;
  if (trimmed.length > max) return `Keep the ${label} shorter.`;
  return undefined;
}

/** The fields that differ from the record, so a correction sends only what changed. */
export function changedFields<Body extends Record<string, unknown>>(
  draft: Body,
  saved: Partial<Record<keyof Body, unknown>>,
): Partial<Body> {
  const changes: Partial<Body> = {};
  for (const key of Object.keys(draft) as (keyof Body)[]) {
    if (draft[key] !== saved[key]) changes[key] = draft[key];
  }
  return changes;
}

function DialogFrame({
  title,
  description,
  pending,
  failure,
  submitLabel,
  pendingLabel,
  onSubmit,
  onClose,
  children,
}: {
  title: string;
  description: string;
  pending: boolean;
  failure: string | null;
  submitLabel: string;
  pendingLabel: string;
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
      <DialogContent className="sm:max-w-lg">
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

interface LicenceErrors {
  number?: string;
  issuingBody?: string;
  issuedOn?: string;
  expiresOn?: string;
}

function licenceErrorsOf(draft: RecordLicenceBody, today: string): LicenceErrors {
  const errors: LicenceErrors = {};
  const number = textError(draft.number, 'licence number', TEXT_MAX);
  if (number) errors.number = number;
  const issuingBody = textError(draft.issuingBody, 'issuing body', LONG_TEXT_MAX);
  if (issuingBody) errors.issuingBody = issuingBody;
  if (!draft.issuedOn || draft.issuedOn > today) errors.issuedOn = 'Choose the day it was issued.';
  if (!draft.expiresOn) errors.expiresOn = 'Choose the expiry date written on it.';
  else if (draft.issuedOn && draft.expiresOn <= draft.issuedOn) {
    errors.expiresOn = 'The expiry date must be after the issue date.';
  }
  return errors;
}

/**
 * Records an office's licence as written on it, or corrects the current one.
 * Recording a licence for an office that has one is the renewal: the old one
 * stays in the history.
 */
export function LicenceDialog({
  branch,
  licence,
  mode,
  onClose,
}: {
  branch: { id: string; name: string };
  licence: Licence | null;
  /** `record` adds a licence or a renewal; `correct` fixes the current one. */
  mode: 'record' | 'correct';
  onClose: () => void;
}) {
  const refresh = useOfficeRefresh(branch.id);
  const start = mode === 'correct' && licence ? licence : null;
  const [draft, setDraft] = useState<RecordLicenceBody>({
    number: start?.number ?? '',
    issuingBody: start?.issuingBody ?? licence?.issuingBody ?? '',
    issuedOn: start?.issuedOn ?? '',
    expiresOn: start?.expiresOn ?? '',
  });
  const [errors, setErrors] = useLiveErrors<LicenceErrors>({}, errorsNow, [draft]);
  const save = useMutation({
    mutationFn: async (body: RecordLicenceBody) => {
      if (start) {
        await updateLicence(start.id, changedFields(body, start));
        return;
      }
      await recordLicence(branch.id, body);
    },
    onSuccess: async () => {
      toast.success(start ? 'Licence corrected' : 'Licence recorded');
      await refresh();
      onClose();
    },
  });
  const set = (next: Partial<RecordLicenceBody>) =>
    setDraft((previous) => ({ ...previous, ...next }));

  function bodyNow(): RecordLicenceBody {
    return {
      ...draft,
      number: draft.number.trim(),
      issuingBody: draft.issuingBody.trim(),
    };
  }

  /** The form's checks on what is on screen now. */
  function errorsNow(): LicenceErrors {
    return licenceErrorsOf(bodyNow(), todayIso());
  }

  function submit() {
    const body = bodyNow();
    const next = errorsNow();
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    if (start && Object.keys(changedFields(body, start)).length === 0) {
      onClose();
      return;
    }
    save.mutate(body);
  }

  const renewing = mode === 'record' && licence !== null;
  return (
    <DialogFrame
      title={
        start
          ? `Correct the licence of ${branch.name}`
          : renewing
            ? `Record the renewed licence of ${branch.name}`
            : `Record the licence of ${branch.name}`
      }
      description={
        start
          ? 'Fix a detail typed wrongly. For a new licence, record the renewal instead so the old one stays in the history.'
          : 'Write each detail as it appears on the licence. The current one moves to the history.'
      }
      pending={save.isPending}
      failure={
        save.isError
          ? complianceFailureMessage(save.error, 'Could not save the licence. Try again.')
          : null
      }
      submitLabel={start ? 'Save correction' : 'Record licence'}
      pendingLabel="Saving"
      onSubmit={submit}
      onClose={onClose}
    >
      <Field label="Licence number" hint="As written on the licence." error={errors.number}>
        <Input
          placeholder="Number on the licence"
          autoComplete="off"
          spellCheck={false}
          value={draft.number}
          onChange={(event) => set({ number: event.target.value })}
        />
      </Field>
      <Field label="Issuing body" hint="As written on the licence." error={errors.issuingBody}>
        <Input
          placeholder="Name of the issuing office"
          autoComplete="off"
          value={draft.issuingBody}
          onChange={(event) => set({ issuingBody: event.target.value })}
        />
      </Field>
      <Field label="Issued on (AD)" error={errors.issuedOn}>
        <DatePicker
          value={draft.issuedOn}
          onChange={(issuedOn) => set({ issuedOn })}
          max={todayIso()}
          presets={PAST_PRESETS}
        />
      </Field>
      <Field label="Expires on (AD)" error={errors.expiresOn}>
        <DatePicker
          value={draft.expiresOn}
          onChange={(expiresOn) => set({ expiresOn })}
          presets={EXPIRY_PRESETS}
          {...(draft.issuedOn ? { min: addDays(draft.issuedOn, 1) } : {})}
        />
      </Field>
    </DialogFrame>
  );
}

interface DepositDraft {
  form: DepositForm;
  bank: string;
  reference: string;
  amountText: string;
  depositedOn: string;
  hasExpiry: boolean;
  expiresOn: string;
}

interface DepositErrors {
  bank?: string;
  reference?: string;
  amount?: string;
  depositedOn?: string;
  expiresOn?: string;
}

function depositDraftOf(deposit: Deposit | null): DepositDraft {
  return {
    form: deposit?.form ?? 'cash_deposit',
    bank: deposit?.bank ?? '',
    reference: deposit?.reference ?? '',
    amountText: deposit ? minorToDecimalText(deposit.amountMinor) : '',
    depositedOn: deposit?.depositedOn ?? '',
    hasExpiry: deposit ? deposit.expiresOn !== null : false,
    expiresOn: deposit?.expiresOn ?? '',
  };
}

function depositErrorsOf(draft: DepositDraft, today: string): DepositErrors {
  const errors: DepositErrors = {};
  const bank = textError(draft.bank, 'bank', TEXT_MAX);
  if (bank) errors.bank = bank;
  const reference = textError(draft.reference, 'reference', TEXT_MAX);
  if (reference) errors.reference = reference;
  const amount = parseMoneyToMinor(draft.amountText);
  if (!amount.ok || amount.minor <= 0)
    errors.amount = 'Write the amount the bank shows, in rupees.';
  if (!draft.depositedOn || draft.depositedOn > today) {
    errors.depositedOn = 'Choose the day it was deposited or issued.';
  }
  if (draft.hasExpiry && !draft.expiresOn) errors.expiresOn = 'Choose the expiry date.';
  else if (draft.hasExpiry && draft.depositedOn && draft.expiresOn <= draft.depositedOn) {
    errors.expiresOn = 'The expiry date must be after the deposit date.';
  }
  return errors;
}

function depositBodyOf(draft: DepositDraft): RecordDepositBody {
  const amount = parseMoneyToMinor(draft.amountText);
  return {
    form: draft.form,
    bank: draft.bank.trim(),
    reference: draft.reference.trim(),
    amountMinor: amount.ok ? amount.minor : 0,
    depositedOn: draft.depositedOn,
    expiresOn: draft.hasExpiry ? draft.expiresOn : null,
  };
}

/** Records an office's security deposit as the bank wrote it, or corrects the current one. */
export function DepositDialog({
  branch,
  deposit,
  mode,
  onClose,
}: {
  branch: { id: string; name: string };
  deposit: Deposit | null;
  mode: 'record' | 'correct';
  onClose: () => void;
}) {
  const refresh = useOfficeRefresh(branch.id);
  const start = mode === 'correct' && deposit ? deposit : null;
  const [draft, setDraft] = useState<DepositDraft>(depositDraftOf(start));
  const [errors, setErrors] = useLiveErrors<DepositErrors>({}, errorsNow, [draft]);
  const save = useMutation({
    mutationFn: async (body: RecordDepositBody) => {
      if (start) {
        await updateDeposit(start.id, changedFields(body, start));
        return;
      }
      await recordDeposit(branch.id, body);
    },
    onSuccess: async () => {
      toast.success(start ? 'Deposit corrected' : 'Deposit recorded');
      await refresh();
      onClose();
    },
  });
  const set = (next: Partial<DepositDraft>) => setDraft((previous) => ({ ...previous, ...next }));

  /** The form's checks on what is on screen now. */
  function errorsNow(): DepositErrors {
    return depositErrorsOf(draft, todayIso());
  }

  function submit() {
    const next = errorsNow();
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const body = depositBodyOf(draft);
    if (start && Object.keys(changedFields(body, start)).length === 0) {
      onClose();
      return;
    }
    save.mutate(body);
  }

  return (
    <DialogFrame
      title={
        start ? `Correct the deposit of ${branch.name}` : `Record the deposit of ${branch.name}`
      }
      description={
        start
          ? 'Fix a detail typed wrongly. For a new deposit or a renewed security, record it instead so the old one stays in the history.'
          : 'Write each detail as the bank wrote it. The current one moves to the history.'
      }
      pending={save.isPending}
      failure={
        save.isError
          ? complianceFailureMessage(save.error, 'Could not save the deposit. Try again.')
          : null
      }
      submitLabel={start ? 'Save correction' : 'Record deposit'}
      pendingLabel="Saving"
      onSubmit={submit}
      onClose={onClose}
    >
      <Field label="Form">
        <SegmentedControl
          value={draft.form}
          onChange={(form) =>
            set({ form, hasExpiry: form === 'bank_guarantee' || draft.hasExpiry })
          }
          options={DEPOSIT_FORMS.map((form) => ({ value: form, label: DEPOSIT_FORM_LABELS[form] }))}
        />
      </Field>
      <Field label="Bank" error={errors.bank}>
        <Input
          placeholder="Name of the bank"
          autoComplete="off"
          value={draft.bank}
          onChange={(event) => set({ bank: event.target.value })}
        />
      </Field>
      <Field label="Reference" hint="As printed by the bank." error={errors.reference}>
        <Input
          placeholder="Reference from the bank"
          autoComplete="off"
          spellCheck={false}
          value={draft.reference}
          onChange={(event) => set({ reference: event.target.value })}
        />
      </Field>
      <Field label="Amount (NPR)" error={errors.amount}>
        <Input
          placeholder={FIELD_EXAMPLES.amount}
          inputMode="decimal"
          autoComplete="off"
          className="tabular"
          value={draft.amountText}
          onChange={(event) => set({ amountText: event.target.value })}
        />
      </Field>
      <Field label="Deposited or issued on (AD)" error={errors.depositedOn}>
        <DatePicker
          value={draft.depositedOn}
          onChange={(depositedOn) => set({ depositedOn })}
          max={todayIso()}
          presets={PAST_PRESETS}
        />
      </Field>
      <label className="flex items-center justify-between gap-3 text-[13px] font-medium">
        It has an expiry date
        <Switch checked={draft.hasExpiry} onCheckedChange={(hasExpiry) => set({ hasExpiry })} />
      </label>
      {draft.hasExpiry ? (
        <Field label="Expires on (AD)" error={errors.expiresOn}>
          <DatePicker
            value={draft.expiresOn}
            onChange={(expiresOn) => set({ expiresOn })}
            presets={EXPIRY_PRESETS}
            {...(draft.depositedOn ? { min: addDays(draft.depositedOn, 1) } : {})}
          />
        </Field>
      ) : null}
    </DialogFrame>
  );
}
