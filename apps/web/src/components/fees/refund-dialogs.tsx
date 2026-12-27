import {
  REFUND_COMMITTED_STATUSES,
  REFUND_REASONS,
  type Refund,
  type RefundReason,
  type RequestRefundBody,
  type StudentFees,
} from '@aos/shared';
import {
  FIELD_EXAMPLES,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FormMessage,
  Input,
  Select,
  Textarea,
  todayIso,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { useState, type ReactNode, type SubmitEvent } from 'react';
import { decideRefund, recordRefundPayment, requestRefund } from '@/lib/fees-actions';
import { feeFailureMessage } from '@/lib/fees-errors';
import { FEE_CURRENCY_CODE, REFUND_REASON_LABELS } from '@/lib/fees-labels';
import { optionsOf } from '@/lib/labels';
import { formatMoney, minorToDecimalText, parseMoneyToMinor } from '@/lib/money';
import {
  EMPTY_PAYMENT,
  PaymentFields,
  paymentErrorsOf,
  type PaymentDraft,
  type PaymentErrors,
} from './payment-fields';
import { useFeeRefresh } from './use-fee-refresh';

const NOTE_MAX_LENGTH = 1000;
const ANY_INVOICE = 'any';
const REASON_OPTIONS = optionsOf(REFUND_REASONS, REFUND_REASON_LABELS);

/** A dialog shell for the refund forms: a form, its title, a failure line and two buttons. */
function RefundForm({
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

function noteError(note: string, required: boolean, missing: string): string | undefined {
  const trimmed = note.trim();
  if (required && !trimmed) return missing;
  if (trimmed.length > NOTE_MAX_LENGTH) return 'Keep the note to a short paragraph.';
  return undefined;
}

/**
 * What can still be refunded to a student: live receipts less refunds that
 * are requested, approved or paid. The API checks the same and decides.
 */
export function refundableMinor(fees: StudentFees): number {
  const committed = fees.refunds
    .filter((refund) => REFUND_COMMITTED_STATUSES.some((status) => status === refund.status))
    .reduce((total, refund) => total + refund.amountMinor, 0);
  return Math.max(0, fees.totals.receivedMinor - committed);
}

interface RequestErrors {
  amount?: string;
  reason?: string;
  note?: string;
}

/**
 * Asks for a refund to a student. The owner approves or declines it; nothing
 * is paid by asking. After a visa refusal it starts from what is owed under
 * the consultancy's own terms.
 */
export function RequestRefundDialog({ fees, onClose }: { fees: StudentFees; onClose: () => void }) {
  const refresh = useFeeRefresh();
  const limit = refundableMinor(fees);
  const owed = fees.refusalRefund?.owedMinor ?? 0;
  const [invoiceId, setInvoiceId] = useState(ANY_INVOICE);
  const [amount, setAmount] = useState(owed > 0 ? minorToDecimalText(Math.min(owed, limit)) : '');
  const [reason, setReason] = useState<RefundReason | ''>(owed > 0 ? 'visa_refused' : '');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useLiveErrors<RequestErrors>({}, errorsNow, [amount, reason, note]);
  const invoiceOptions = [
    { value: ANY_INVOICE, label: 'Not against one invoice' },
    ...fees.invoices
      .filter((invoice) => invoice.paymentStatus !== 'void' && invoice.receivedMinor > 0)
      .map((invoice) => ({
        value: invoice.id,
        label: invoice.number,
        description: `${formatMoney(invoice.receivedMinor, FEE_CURRENCY_CODE)} received`,
      })),
  ];
  const request = useMutation({
    mutationFn: (body: RequestRefundBody) => requestRefund(fees.student.id, body),
    onSuccess: async () => {
      toast.success('Refund requested');
      await refresh({ studentId: fees.student.id });
      onClose();
    },
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): RequestErrors {
    const parsed = parseMoneyToMinor(amount);
    const next: RequestErrors = {};
    if (!parsed.ok || parsed.minor <= 0) next.amount = 'Write the amount to refund.';
    else if (parsed.minor > limit) {
      next.amount = `At most ${formatMoney(limit, FEE_CURRENCY_CODE)} can be refunded.`;
    }
    if (!reason) next.reason = 'Choose the reason.';
    const noteProblem = noteError(note, reason === 'other', 'Say why, since the reason is other.');
    if (noteProblem) next.note = noteProblem;
    return next;
  }

  function submit() {
    const parsed = parseMoneyToMinor(amount);
    const next = errorsNow();
    setErrors(next);
    if (Object.keys(next).length > 0 || !parsed.ok || !reason) return;
    request.mutate({
      amountMinor: parsed.minor,
      reasonCategory: reason,
      ...(invoiceId === ANY_INVOICE ? {} : { invoiceId }),
      ...(note.trim() ? { note: note.trim() } : {}),
    });
  }

  return (
    <RefundForm
      title="Request a refund"
      description={`For ${fees.student.fullName}. The owner approves or declines it, then the payment from your bank is recorded.`}
      pending={request.isPending}
      failure={
        request.isError
          ? feeFailureMessage(request.error, 'Could not request the refund. Try again.')
          : null
      }
      submitLabel="Request refund"
      pendingLabel="Requesting"
      onSubmit={submit}
      onClose={onClose}
    >
      <Field label="Reason" error={errors.reason}>
        <Select<RefundReason>
          value={reason}
          onChange={setReason}
          options={REASON_OPTIONS}
          placeholder="Choose the reason"
        />
      </Field>
      <Field
        label="Against an invoice"
        hint="Optional. A refund against one invoice is capped by it."
      >
        <Select<string> value={invoiceId} onChange={setInvoiceId} options={invoiceOptions} />
      </Field>
      <Field
        label="Amount (NPR)"
        hint={`Up to ${formatMoney(limit, FEE_CURRENCY_CODE)} can be refunded.`}
        error={errors.amount}
      >
        <Input
          placeholder={FIELD_EXAMPLES.amount}
          inputMode="decimal"
          autoComplete="off"
          className="tabular"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
      </Field>
      <Field label="Note" aside={reason === 'other' ? undefined : 'Optional'} error={errors.note}>
        <Textarea
          placeholder="Anything colleagues should know"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </Field>
    </RefundForm>
  );
}

export type RefundDecision = 'approved' | 'declined';

/** The owner approves or declines a requested refund. A decline says why. */
export function DecideRefundDialog({
  refund,
  decision,
  onClose,
}: {
  refund: Refund;
  decision: RefundDecision;
  onClose: () => void;
}) {
  const refresh = useFeeRefresh();
  const [note, setNote] = useState('');
  const approving = decision === 'approved';
  const [error, setError] = useLiveErrors<string | undefined>(undefined, errorNow, [note]);
  const decide = useMutation({
    mutationFn: () =>
      decideRefund(refund.id, { decision, ...(note.trim() ? { note: note.trim() } : {}) }),
    onSuccess: async () => {
      toast.success(approving ? 'Refund approved' : 'Refund declined');
      await refresh({ studentId: refund.student.id });
      onClose();
    },
  });

  /** The check on what is on screen now. */
  function errorNow(): string | undefined {
    return noteError(note, !approving, 'Say why the refund is declined.');
  }

  function submit() {
    const problem = errorNow();
    setError(problem);
    if (!problem) decide.mutate();
  }

  return (
    <RefundForm
      title={approving ? 'Approve this refund?' : 'Decline this refund?'}
      description={
        approving
          ? `${formatMoney(refund.amountMinor, FEE_CURRENCY_CODE)} to ${refund.student.fullName}. Approving does not pay it: the payment from your bank is recorded next.`
          : `${formatMoney(refund.amountMinor, FEE_CURRENCY_CODE)} to ${refund.student.fullName}. A declined refund is final; a new request can be made.`
      }
      pending={decide.isPending}
      failure={
        decide.isError
          ? feeFailureMessage(decide.error, 'Could not record the decision. Try again.')
          : null
      }
      submitLabel={approving ? 'Approve refund' : 'Decline refund'}
      pendingLabel={approving ? 'Approving' : 'Declining'}
      onSubmit={submit}
      onClose={onClose}
    >
      <Field label="Note" aside={approving ? 'Optional' : undefined} error={error}>
        <Textarea
          placeholder="Anything colleagues should know"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </Field>
    </RefundForm>
  );
}

/** Records an approved refund as paid, with the channel, date and reference. */
export function RecordRefundPaymentDialog({
  refund,
  onClose,
}: {
  refund: Refund;
  onClose: () => void;
}) {
  const refresh = useFeeRefresh();
  const [payment, setPayment] = useState<PaymentDraft>(EMPTY_PAYMENT);
  const [errors, setErrors] = useLiveErrors<PaymentErrors>({}, errorsNow, [payment]);
  const pay = useMutation({
    mutationFn: (body: Parameters<typeof recordRefundPayment>[1]) =>
      recordRefundPayment(refund.id, body),
    onSuccess: async () => {
      toast.success('Refund payment recorded');
      await refresh({ studentId: refund.student.id });
      onClose();
    },
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): PaymentErrors {
    return paymentErrorsOf(payment, todayIso());
  }

  function submit() {
    const next = errorsNow();
    setErrors(next);
    if (Object.keys(next).length > 0 || !payment.channel) return;
    pay.mutate({
      channel: payment.channel,
      paidOn: payment.paidOn,
      reference: payment.reference.trim(),
    });
  }

  return (
    <RefundForm
      title="Record the refund payment"
      description={`${formatMoney(refund.amountMinor, FEE_CURRENCY_CODE)} to ${refund.student.fullName}, paid from your bank.`}
      pending={pay.isPending}
      failure={
        pay.isError
          ? feeFailureMessage(pay.error, 'Could not record the payment. Try again.')
          : null
      }
      submitLabel="Record payment"
      pendingLabel="Recording"
      onSubmit={submit}
      onClose={onClose}
    >
      <PaymentFields
        draft={payment}
        errors={errors}
        onChange={(next) => setPayment((previous) => ({ ...previous, ...next }))}
        dateLabel="Paid on"
      />
    </RefundForm>
  );
}
