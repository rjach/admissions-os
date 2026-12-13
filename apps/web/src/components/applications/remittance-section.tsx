import { type RecordRemittanceBody } from '@aos/shared';
import {
  FIELD_EXAMPLES,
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
  formatIsoDate,
  Input,
  ListLoading,
  Section,
  SegmentedControl,
  todayIso,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Landmark } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { PAST_PRESETS } from '@/components/fees/payment-fields';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { recordRemittance } from '@/lib/fees-actions';
import { feeKeys, remittancesQueryOptions } from '@/lib/fees-api';
import { feeFailureMessage, NOC_NOT_ISSUED } from '@/lib/fees-errors';
import { formatDateTime } from '@/lib/format';
import { formatMoney, parseMoneyToMinor } from '@/lib/money';

/** The currencies a remittance is sent in from Nepal to Australia. */
const REMITTANCE_CURRENCIES = ['NPR', 'AUD'] as const;
type RemittanceCurrency = (typeof REMITTANCE_CURRENCIES)[number];
const TEXT_MAX_LENGTH = 100;

/**
 * Money the bank sent to the institution for this application
 * (`docs/03-workflows.md`, step 7). Recorded only once the NOC is issued
 * (`np.noc-before-payment`); the API refuses otherwise.
 */
export function RemittanceSection({
  applicationId,
  nocIssued,
  canRecord,
  title = 'Remittances',
  description = 'Payments the bank sent to the institution for this application.',
}: {
  applicationId: string;
  /** Payment unlocks only once the NOC is issued (`np.noc-before-payment`). */
  nocIssued: boolean;
  canRecord: boolean;
  /** The fees page names the application here, since it lists several. */
  title?: string;
  description?: string;
}) {
  const [recording, setRecording] = useState(false);
  const remittances = useInfiniteQuery(remittancesQueryOptions(applicationId));
  const items = remittances.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <Section
      title={title}
      description={description}
      actions={
        canRecord ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={!nocIssued}
            onClick={() => setRecording(true)}
          >
            <Landmark aria-hidden="true" />
            Record remittance
          </Button>
        ) : null
      }
    >
      <div className="grid gap-4">
        {canRecord && !nocIssued ? (
          <p className="text-muted-foreground text-[13px]">{NOC_NOT_ISSUED}</p>
        ) : null}
        {remittances.isPending ? (
          <ListLoading rows={2} label="Loading remittances" />
        ) : remittances.isError ? (
          <ErrorState error={remittances.error} onRetry={() => void remittances.refetch()} />
        ) : items.length === 0 ? (
          <NoRecordsState
            title="No remittances recorded"
            description="When the bank sends the deposit or tuition to the institution, record its date, amount and reference here."
          />
        ) : (
          <>
            <RecordList label="Remittances">
              {items.map((remittance) => (
                <RecordRow key={remittance.id} className="flex-wrap sm:flex-nowrap">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{remittance.bank}</p>
                    <p className="text-muted-foreground tabular truncate text-[13px]">
                      {`${formatIsoDate(remittance.paidOn)} · ${remittance.reference}`}
                    </p>
                    <p className="text-muted-foreground tabular truncate text-xs">
                      {`Recorded ${formatDateTime(remittance.recordedAt)}, ${remittance.recordedBy?.name ?? 'a former colleague'}`}
                    </p>
                  </div>
                  <span className="tabular text-[13px]">
                    {formatMoney(remittance.amountMinor, remittance.currency)}
                  </span>
                </RecordRow>
              ))}
            </RecordList>
            <ShowMore {...remittances} failedText="Could not load more remittances. Try again." />
          </>
        )}
      </div>
      {recording ? (
        <RecordRemittanceDialog applicationId={applicationId} onClose={() => setRecording(false)} />
      ) : null}
    </Section>
  );
}

interface RemittanceDraft {
  bank: string;
  paidOn: string;
  currency: RemittanceCurrency;
  amount: string;
  reference: string;
}

type RemittanceErrors = Partial<Record<keyof RemittanceDraft, string>>;

function shortText(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length > 0 && trimmed.length <= TEXT_MAX_LENGTH;
}

function remittanceErrorsOf(draft: RemittanceDraft, today: string): RemittanceErrors {
  const errors: RemittanceErrors = {};
  if (!shortText(draft.bank)) errors.bank = 'Name the bank that sent the money.';
  if (!draft.paidOn || draft.paidOn > today) errors.paidOn = 'Choose the day the bank sent it.';
  const amount = parseMoneyToMinor(draft.amount);
  if (!amount.ok || amount.minor <= 0) errors.amount = 'Write the amount sent, such as 5000.';
  if (!shortText(draft.reference)) errors.reference = 'Write the reference on the bank’s advice.';
  return errors;
}

function RecordRemittanceDialog({
  applicationId,
  onClose,
}: {
  applicationId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<RemittanceDraft>({
    bank: '',
    paidOn: '',
    currency: 'AUD',
    amount: '',
    reference: '',
  });
  const [errors, setErrors] = useLiveErrors<RemittanceErrors>({}, errorsNow, [draft]);
  const record = useMutation({
    mutationFn: (body: RecordRemittanceBody) => recordRemittance(applicationId, body),
    onSuccess: async () => {
      toast.success('Remittance recorded');
      await queryClient.invalidateQueries({ queryKey: feeKeys.remittances(applicationId) });
      onClose();
    },
  });
  const change = (next: Partial<RemittanceDraft>) =>
    setDraft((previous) => ({ ...previous, ...next }));

  /** The form's checks on what is on screen now. */
  function errorsNow(): RemittanceErrors {
    return remittanceErrorsOf(draft, todayIso());
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorsNow();
    setErrors(next);
    const amount = parseMoneyToMinor(draft.amount);
    if (Object.keys(next).length > 0 || !amount.ok) return;
    record.mutate({
      bank: draft.bank.trim(),
      paidOn: draft.paidOn,
      amountMinor: amount.minor,
      currency: draft.currency,
      reference: draft.reference.trim(),
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !record.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Record a remittance</DialogTitle>
            <DialogDescription>
              Record what the bank sent to the institution, from the bank’s advice. Nothing is sent
              from here.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Bank" hint="As named on its advice." error={errors.bank}>
              <Input
                placeholder="Name of the sending bank"
                value={draft.bank}
                onChange={(event) => change({ bank: event.target.value })}
              />
            </Field>
            <Field label="Sent on" error={errors.paidOn}>
              <DatePicker
                value={draft.paidOn}
                onChange={(paidOn) => change({ paidOn })}
                max={todayIso()}
                presets={PAST_PRESETS}
              />
            </Field>
            <Field label="Currency">
              <SegmentedControl<RemittanceCurrency>
                value={draft.currency}
                onChange={(currency) => change({ currency })}
                options={REMITTANCE_CURRENCIES.map((code) => ({ value: code, label: code }))}
              />
            </Field>
            <Field label={`Amount (${draft.currency})`} error={errors.amount}>
              <Input
                placeholder={FIELD_EXAMPLES.amount}
                inputMode="decimal"
                autoComplete="off"
                className="tabular"
                value={draft.amount}
                onChange={(event) => change({ amount: event.target.value })}
              />
            </Field>
            <Field label="Reference" hint="From the bank’s advice." error={errors.reference}>
              <Input
                placeholder="Reference on the advice"
                autoComplete="off"
                spellCheck={false}
                value={draft.reference}
                onChange={(event) => change({ reference: event.target.value })}
              />
            </Field>
          </div>
          {record.isError ? (
            <FormMessage>
              {feeFailureMessage(record.error, 'Could not record the remittance. Try again.')}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={record.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={record.isPending}>
              {record.isPending ? 'Recording' : 'Record remittance'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
