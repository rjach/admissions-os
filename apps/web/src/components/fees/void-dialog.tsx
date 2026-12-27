import { toast } from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { ReasonDialog } from '@/components/documents/reason-dialog';
import { voidInvoice, voidReceipt } from '@/lib/fees-actions';
import { feeFailureMessage } from '@/lib/fees-errors';
import { useFeeRefresh } from './use-fee-refresh';

export type VoidTarget =
  | { kind: 'invoice'; id: string; number: string; studentId: string }
  | { kind: 'receipt'; id: string; number: string; studentId: string; invoiceId: string };

const TEXT = {
  invoice: {
    description:
      'The invoice keeps its number and is marked void on every copy. This cannot be undone.',
    confirm: 'Void invoice',
    done: 'Invoice voided',
    fallback: 'Could not void the invoice. Try again.',
  },
  receipt: {
    description:
      'The receipt keeps its number and is marked void, and the amount is outstanding on the invoice again. This cannot be undone.',
    confirm: 'Void receipt',
    done: 'Receipt voided',
    fallback: 'Could not void the receipt. Try again.',
  },
} as const;

/** Voids an invoice or a receipt with a reason, after asking. The number is never reused. */
export function VoidDialog({ target, onClose }: { target: VoidTarget; onClose: () => void }) {
  const refresh = useFeeRefresh();
  const text = TEXT[target.kind];
  const run = useMutation({
    mutationFn: async (reason: string) => {
      if (target.kind === 'invoice') await voidInvoice(target.id, reason);
      else await voidReceipt(target.id, reason);
    },
    onSuccess: async () => {
      toast.success(text.done);
      await refresh(
        target.kind === 'invoice'
          ? { studentId: target.studentId, invoiceId: target.id }
          : { studentId: target.studentId, invoiceId: target.invoiceId, receiptId: target.id },
      );
      onClose();
    },
  });
  return (
    <ReasonDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Void ${target.number}?`}
      description={text.description}
      label="Reason"
      placeholder="What went wrong"
      hint="Kept with the record and shown on it. Say what went wrong, such as a wrong amount."
      confirmLabel={text.confirm}
      pendingLabel="Voiding"
      tone="destructive"
      pending={run.isPending}
      failure={run.isError ? feeFailureMessage(run.error, text.fallback) : null}
      onConfirm={(reason) => run.mutate(reason)}
    />
  );
}
