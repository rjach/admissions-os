import {
  FIELD_EXAMPLES,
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
  Input,
  toast,
  todayIso,
  type DatePreset,
} from '@aos/ui';
import { platformCreditRoomMinor, type AdminPlatformInvoiceDetail } from '@aos/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, FileCheck2, Trash2 } from 'lucide-react';
import { useState, type ReactNode, type SubmitEvent } from 'react';
import { FormError, issueFor } from '@/components/form-error';
import { ReasonField, reasonError } from '@/components/reason-field';
import { adminKeys } from '@/lib/admin-api';
import { billingChanges, billingKeys } from '@/lib/billing-api';
import { ISSUE_WARNING_TEXT } from '@/lib/billing-labels';
import { formatMoney, minorToAmountText, parseAmountToMinor } from '@/lib/format';

type Invoice = AdminPlatformInvoiceDetail;
export type InvoiceTask = 'issue' | 'discard' | 'payment' | 'mark-paid' | 'credit-note';

const TENANT_SEES = 'The tenant sees this in its audit log as Admissions OS support.';
const RECEIVED_PRESETS: DatePreset[] = [
  { label: 'Today', days: 0 },
  { label: 'Yesterday', days: -1 },
];

/** After a change: the invoice, the lists, the tenant's admin history, and the numbers if used. */
function useInvoiceChange<TResult>(
  invoice: Invoice,
  send: (body: Record<string, unknown>) => Promise<TResult>,
  done: { message: string; description?: string; usesNumber?: boolean; onDone: () => void },
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: async () => {
      toast.success(done.message, done.description ? { description: done.description } : {});
      done.onDone();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: billingKeys.invoice(invoice.id) }),
        queryClient.invalidateQueries({ queryKey: billingKeys.invoiceLists }),
        queryClient.invalidateQueries({ queryKey: adminKeys.tenant(invoice.organisationId) }),
        ...(done.usesNumber
          ? [queryClient.invalidateQueries({ queryKey: billingKeys.fiscalYears })]
          : []),
      ]);
    },
  });
}

/** What finance should know before issuing a draft, from the API. Shown on the draft and in Issue. */
export function IssueWarnings({ invoice }: { invoice: Invoice }) {
  if (invoice.status !== 'draft' || invoice.issueWarnings.length === 0) return null;
  return (
    <ul
      aria-label="Before you issue"
      className="border-warning/40 bg-warning/8 grid gap-1 rounded-md border px-3 py-2 text-[13px] print:hidden"
    >
      {invoice.issueWarnings.map((warning) => (
        <li key={warning}>{ISSUE_WARNING_TEXT[warning]}</li>
      ))}
    </ul>
  );
}

/** A confirmation that needs only a reason: issue, discard, mark paid. */
function ReasonConfirm({
  invoice,
  task,
  onClose,
}: {
  invoice: Invoice;
  task: 'issue' | 'discard' | 'mark-paid';
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const total = formatMoney(invoice.totalMinor, invoice.currency);
  const copy = {
    issue: {
      icon: <FileCheck2 />,
      title: `Issue this invoice for ${total}?`,
      description: `It takes the next invoice number of the current fiscal year, records our details and ${invoice.organisationName}’s as they are now, and appears on their billing page. An issued invoice cannot be edited; correct it with a credit note.`,
      confirm: 'Issue invoice',
      pending: 'Issuing',
      done: 'Invoice issued',
      send: billingChanges.issueInvoice,
    },
    discard: {
      icon: <Trash2 />,
      title: 'Discard this draft?',
      description:
        'It is kept as discarded, never numbered and never shown to the tenant. Draft again if you need it.',
      confirm: 'Discard draft',
      pending: 'Discarding',
      done: 'Draft discarded',
      send: billingChanges.discardInvoice,
    },
    'mark-paid': {
      icon: <CircleCheck />,
      title: 'Mark this invoice paid?',
      description: `The payments recorded cover the ${formatMoney(invoice.totalMinor - invoice.creditedMinor, invoice.currency)} due. No more payments can be recorded against it.`,
      confirm: 'Mark paid',
      pending: 'Marking paid',
      done: 'Invoice marked paid',
      send: billingChanges.markPaid,
    },
  }[task];
  const change = useInvoiceChange(invoice, (body) => copy.send(invoice.id, body), {
    message: copy.done,
    ...(task === 'issue' ? { description: TENANT_SEES, usesNumber: true } : {}),
    onDone: onClose,
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      icon={copy.icon}
      tone={task === 'discard' ? 'destructive' : 'default'}
      title={copy.title}
      description={copy.description}
      confirmLabel={copy.confirm}
      pendingLabel={copy.pending}
      pending={change.isPending}
      onConfirm={() => {
        setChecked(true);
        if (!reasonError(reason)) change.mutate({ reason });
      }}
    >
      <div className="grid gap-3">
        {task === 'issue' ? <IssueWarnings invoice={invoice} /> : null}
        <ReasonField
          value={reason}
          onChange={setReason}
          error={
            (checked ? reasonError(reason) : undefined) ?? issueFor(change.error, 'body.reason')
          }
        />
        <FormError error={change.error} />
      </div>
    </ConfirmDialog>
  );
}

function FormDialog({
  title,
  description,
  pending,
  onClose,
  onSubmit,
  submitLabel,
  pendingLabel,
  children,
}: {
  title: string;
  description: string;
  pending: boolean;
  onClose: () => void;
  onSubmit: () => void;
  submitLabel: string;
  pendingLabel: string;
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
          {children}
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

function AmountField({
  label,
  hint,
  value,
  onChange,
  error,
  currency,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
  currency: string;
}) {
  return (
    <Field label={label} hint={hint} error={error}>
      <Input
        placeholder={FIELD_EXAMPLES.amount}
        inputMode="decimal"
        className="tabular pl-14"
        leading={<span className="text-xs font-medium">{currency}</span>}
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/[^\d.,]/g, ''))}
      />
    </Field>
  );
}

/** A bank transfer against an issued invoice. The reference is shown on this page only. */
function PaymentDialog({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const [amount, setAmount] = useState(minorToAmountText(invoice.outstandingMinor));
  const [receivedOn, setReceivedOn] = useState(todayIso());
  const [bankName, setBankName] = useState('');
  const [bankReference, setBankReference] = useState('');
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const change = useInvoiceChange(
    invoice,
    (body) => billingChanges.recordPayment(invoice.id, body),
    { message: 'Payment recorded', description: TENANT_SEES, onDone: onClose },
  );
  const amountMinor = parseAmountToMinor(amount);
  const amountError =
    amountMinor === null || amountMinor < 1
      ? 'Enter the amount received'
      : amountMinor > invoice.outstandingMinor
        ? 'More than is outstanding'
        : undefined;
  const local = checked
    ? {
        amount: amountError,
        bankName: bankName.trim() ? undefined : 'Enter which of our banks received it',
        bankReference: bankReference.trim() ? undefined : 'Enter the reference as written',
        reason: reasonError(reason),
      }
    : {};

  return (
    <FormDialog
      title="Record a bank transfer"
      description={`Outstanding: ${formatMoney(invoice.outstandingMinor, invoice.currency)}. Part payments are allowed. Recording a payment does not mark the invoice paid.`}
      pending={change.isPending}
      onClose={onClose}
      submitLabel="Record payment"
      pendingLabel="Recording payment"
      onSubmit={() => {
        setChecked(true);
        if (amountError || !bankName.trim() || !bankReference.trim() || reasonError(reason)) return;
        change.mutate({ amountMinor, receivedOn, bankName, bankReference, reason });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <AmountField
          label="Amount received"
          hint="As it reached our account."
          value={amount}
          onChange={setAmount}
          currency={invoice.currency}
          error={local.amount ?? issueFor(change.error, 'body.amountMinor')}
        />
        <Field label="Date received" error={issueFor(change.error, 'body.receivedOn')}>
          <DatePicker
            value={receivedOn}
            onChange={setReceivedOn}
            max={todayIso()}
            presets={RECEIVED_PRESETS}
          />
        </Field>
        <Field label="Our bank" error={local.bankName ?? issueFor(change.error, 'body.bankName')}>
          <Input
            autoComplete="off"
            maxLength={100}
            placeholder="Which of our accounts"
            value={bankName}
            onChange={(event) => setBankName(event.target.value)}
          />
        </Field>
        <Field
          label="Bank reference"
          hint="Exactly as on the bank statement."
          error={local.bankReference ?? issueFor(change.error, 'body.bankReference')}
        >
          <Input
            placeholder="Reference from the bank statement"
            autoComplete="off"
            maxLength={100}
            value={bankReference}
            onChange={(event) => setBankReference(event.target.value)}
          />
        </Field>
      </div>
      <ReasonField
        value={reason}
        onChange={setReason}
        error={local.reason ?? issueFor(change.error, 'body.reason')}
        placeholder="For example: transfer seen on statement"
      />
      <FormError error={change.error} />
    </FormDialog>
  );
}

/** A credit note: an amount including VAT, at most the total less earlier credit notes. */
function CreditNoteDialog({ invoice, onClose }: { invoice: Invoice; onClose: () => void }) {
  const room = platformCreditRoomMinor(invoice.totalMinor, invoice.creditedMinor);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const change = useInvoiceChange(
    invoice,
    (body) => billingChanges.issueCreditNote(invoice.id, body),
    { message: 'Credit note issued', description: TENANT_SEES, usesNumber: true, onDone: onClose },
  );
  const amountMinor = parseAmountToMinor(amount);
  const amountError =
    amountMinor === null || amountMinor < 1
      ? 'Enter the amount to credit'
      : amountMinor > room
        ? `At most ${formatMoney(room, invoice.currency)}`
        : undefined;

  return (
    <FormDialog
      title="Issue a credit note"
      description={`Against ${invoice.number ?? 'this invoice'}. It takes the next credit note number. On a paid invoice, a credit means money is owed back, which is settled outside the product.`}
      pending={change.isPending}
      onClose={onClose}
      submitLabel="Issue credit note"
      pendingLabel="Issuing credit note"
      onSubmit={() => {
        setChecked(true);
        if (amountError || reasonError(reason)) return;
        change.mutate({ amountMinor, reason });
      }}
    >
      <AmountField
        label="Amount, including VAT"
        hint={`Up to ${formatMoney(room, invoice.currency)}. The VAT is split in the invoice’s own proportion.`}
        value={amount}
        onChange={setAmount}
        currency={invoice.currency}
        error={(checked ? amountError : undefined) ?? issueFor(change.error, 'body.amountMinor')}
      />
      <ReasonField
        label="Reason, printed on the credit note"
        hint="The tenant reads this on the note. Kept in the admin audit log with your name."
        value={reason}
        onChange={setReason}
        error={(checked ? reasonError(reason) : undefined) ?? issueFor(change.error, 'body.reason')}
        placeholder="For example: second branch closed on 10 January"
      />
      <FormError error={change.error} />
    </FormDialog>
  );
}

/** The dialog for one task on an invoice, or nothing. */
export function InvoiceTaskDialog({
  invoice,
  task,
  onClose,
}: {
  invoice: Invoice;
  task: InvoiceTask | null;
  onClose: () => void;
}) {
  if (task === 'payment') return <PaymentDialog invoice={invoice} onClose={onClose} />;
  if (task === 'credit-note') return <CreditNoteDialog invoice={invoice} onClose={onClose} />;
  if (task) return <ReasonConfirm invoice={invoice} task={task} onClose={onClose} />;
  return null;
}

/** Which tasks an invoice allows now, from its state. The API checks each again. */
export function availableTasks(invoice: Invoice): InvoiceTask[] {
  if (invoice.status === 'draft') return ['issue', 'discard'];
  if (invoice.status !== 'issued') return [];
  const tasks: InvoiceTask[] = [];
  if (invoice.paymentStatus !== 'paid' && invoice.outstandingMinor > 0) tasks.push('payment');
  if (invoice.paymentStatus !== 'paid' && invoice.coveredByPayments) tasks.push('mark-paid');
  if (platformCreditRoomMinor(invoice.totalMinor, invoice.creditedMinor) > 0) {
    tasks.push('credit-note');
  }
  return tasks;
}
