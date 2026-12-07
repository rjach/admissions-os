import { useQueryClient } from '@tanstack/react-query';
import { feeKeys } from '@/lib/fees-api';

/**
 * Refreshes what a change to one student's money can move: the `/fees`
 * lists, that student's fees, and the printable invoice or receipt named.
 * The schedule and other students are left alone.
 */
export function useFeeRefresh() {
  const queryClient = useQueryClient();
  return ({
    studentId,
    invoiceId,
    receiptId,
  }: {
    studentId: string;
    invoiceId?: string | null;
    receiptId?: string | null;
  }) =>
    Promise.all(
      [
        feeKeys.lists(),
        feeKeys.student(studentId),
        ...(invoiceId ? [feeKeys.invoice(invoiceId)] : []),
        ...(receiptId ? [feeKeys.receipt(receiptId)] : []),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}
