import { type InvoiceListItem, type PaymentChannel } from '@aos/shared';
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
  todayIso,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { recordReceipt } from '@/lib/fees-actions';
import { feeFailureMessage } from '@/lib/fees-errors';
import { FEE_CURRENCY_CODE } from '@/lib/fees-labels';
import { formatMoney, minorToDecimalText, parseMoneyToMinor } from '@/lib/money';
import {
  EMPTY_PAYMENT,
  PaymentFields,
  paymentErrorsOf,
  type PaymentDraft,
  type PaymentErrors,
} from './payment-fields';
import { useFeeRefresh } from './use-fee-refresh';

type PayableInvoice = Pick<InvoiceListItem, 'id' | 'number' | 'outstandingMinor' | 'student'>;

interface ReceiptErrors extends PaymentErrors {
  amount?: string;
}

/**
 * The amount's problem, if any: more than zero and at most what is outstanding.
 *
 * @returns The sentence, or undefined when the amount is fine
 */
export function receiptAmountError(text: string, outstandingMinor: number): string | undefined {
  const parsed = parseMoneyToMinor(text);
  if (!parsed.ok || parsed.minor <= 0) return 'Write the amount received, such as 25000.';
  if (parsed.minor > outstandingMinor) {
    return `This is more than the ${formatMoney(outstandingMinor, FEE_CURRENCY_CODE)} outstanding.`;
  }
  return undefined;
}

/**
 * Records a payment the consultancy's bank received against an invoice
 * (`docs/03-workflows.md`, step 9). The API numbers the receipt.
 */
export function RecordPaymentDialog({
  invoice,
  onClose,
}: {
  invoice: PayableInvoice;
  onClose: () => void;
}) {
  const refresh = useFeeRefresh();
  const [amount, setAmount] = useState(minorToDecimalText(invoice.outstandingMinor));
  const [payment, setPayment] = useState<PaymentDraft>(EMPTY_PAYMENT);
  const [errors, setErrors] = useLiveErrors<ReceiptErrors>({}, errorsNow, [amount, payment]);
  const record = useMutation({
    mutationFn: (body: {
      amountMinor: number;
      channel: PaymentChannel;
      paidOn: string;
      bankReference: string;
    }) => recordReceipt(invoice.id, body),
    onSuccess: async (result) => {
      toast.success(`Receipt ${result.number} recorded`);
      await refresh({ studentId: invoice.student.id, invoiceId: invoice.id });
      onClose();
    },
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): ReceiptErrors {
    const amountError = receiptAmountError(amount, invoice.outstandingMinor);
    return {
      ...paymentErrorsOf(payment, todayIso()),
      ...(amountError ? { amount: amountError } : {}),
    };
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorsNow();
    setErrors(next);
    const parsed = parseMoneyToMinor(amount);
    if (Object.keys(next).length > 0 || !parsed.ok || !payment.channel) return;
    record.mutate({
      amountMinor: parsed.minor,
      channel: payment.channel,
      paidOn: payment.paidOn,
      bankReference: payment.reference.trim(),
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !record.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{`Record a payment on ${invoice.number}`}</DialogTitle>
            <DialogDescription>
              {`For ${invoice.student.fullName}. Fees are received by bank or digital channel only. Record what reached your account; a receipt number is given when you save.`}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field
              label="Amount received (NPR)"
              hint={`Up to ${formatMoney(invoice.outstandingMinor, FEE_CURRENCY_CODE)} is outstanding.`}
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
            <PaymentFields
              draft={payment}
              errors={errors}
              onChange={(next) => setPayment((previous) => ({ ...previous, ...next }))}
              dateLabel="Paid on"
            />
          </div>
          {record.isError ? (
            <FormMessage>
              {feeFailureMessage(record.error, 'Could not record the payment. Try again.')}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={record.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={record.isPending}>
              {record.isPending ? 'Recording' : 'Record payment'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
