import { type Role, type StudentFees } from '@aos/shared';
import { Section } from '@aos/ui';
import { useQuery } from '@tanstack/react-query';
import { Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { RecordList } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { studentFeesQueryOptions } from '@/lib/fees-api';
import { FEE_CURRENCY_CODE } from '@/lib/fees-labels';
import { formatMoney } from '@/lib/money';
import { InvoiceRow, ReceiptRow, RefundRow } from './fee-rows';
import { StudentFeesSkeleton } from './student-fees-skeleton';

/**
 * One student's fees: totals, any refund owed after a visa refusal, then
 * invoices, receipts and refunds. With a role, each row offers what that
 * role may do; with none it is read-only, as on the student record.
 */
export function StudentFeesView({
  studentId,
  role,
  emptyAction,
}: {
  studentId: string;
  role: Role | null;
  /** The way to start, shown when the student has no invoice yet. */
  emptyAction?: ReactNode;
}) {
  const fees = useQuery(studentFeesQueryOptions(studentId));
  if (fees.isPending) return <StudentFeesSkeleton />;
  if (fees.isError) return <ErrorState error={fees.error} onRetry={() => void fees.refetch()} />;
  const data = fees.data;
  if (data.invoices.length === 0 && data.refunds.length === 0) {
    return (
      <NoRecordsState
        title="No fees yet"
        description="Invoices for this student, the payments your bank received against them and any refunds appear here."
        {...(emptyAction ? { action: emptyAction } : {})}
      />
    );
  }
  return (
    <div className="grid gap-8">
      <Totals fees={data} />
      <RefusalNote fees={data} />
      {data.truncated ? (
        <p className="text-muted-foreground text-[13px]">
          This student has many fee records. The newest are shown; the lists on Fees hold the rest.
        </p>
      ) : null}
      {data.invoices.length > 0 ? (
        <Section title="Invoices" card={false}>
          <RecordList label="Invoices">
            {data.invoices.map((invoice) => (
              <InvoiceRow key={invoice.id} invoice={invoice} role={role} showStudent={false} />
            ))}
          </RecordList>
        </Section>
      ) : null}
      <Section title="Receipts" card={false}>
        {data.receipts.length === 0 ? (
          <NoRecordsState
            title="No payments recorded"
            description="Each payment your bank receives against an invoice is recorded with its reference and gets a receipt number."
          />
        ) : (
          <RecordList label="Receipts">
            {data.receipts.map((receipt) => (
              <ReceiptRow key={receipt.id} receipt={receipt} role={role} showStudent={false} />
            ))}
          </RecordList>
        )}
      </Section>
      {data.refunds.length > 0 ? (
        <Section title="Refunds" card={false}>
          <RecordList label="Refunds">
            {data.refunds.map((refund) => (
              <RefundRow key={refund.id} refund={refund} role={role} showStudent={false} />
            ))}
          </RecordList>
        </Section>
      ) : null}
    </div>
  );
}

function Totals({ fees }: { fees: StudentFees }) {
  const tiles = [
    { label: 'Invoiced', value: fees.totals.invoicedMinor },
    { label: 'Received', value: fees.totals.receivedMinor },
    { label: 'Outstanding', value: fees.totals.outstandingMinor },
    { label: 'Refunds paid', value: fees.totals.refundsPaidMinor },
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {tiles.map((tile) => (
        <div key={tile.label} className="bg-card shadow-raised grid gap-1 rounded-lg px-4 py-3">
          <dt className="text-muted-foreground text-xs">{tile.label}</dt>
          <dd className="tabular truncate text-sm font-medium">
            {formatMoney(tile.value, FEE_CURRENCY_CODE)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * After a visa refusal: what the consultancy's own refund terms say is still
 * owed. A figure from the schedule's terms, not advice and not a promise.
 */
function RefusalNote({ fees }: { fees: StudentFees }) {
  if (!fees.refusalRefund) return null;
  const owed = fees.refusalRefund.owedMinor;
  return (
    <div role="note" className="bg-muted flex gap-3 rounded-md px-4 py-3 text-[13px]">
      <Info aria-hidden="true" className="text-muted-foreground mt-0.5 size-4 shrink-0" />
      <p>
        {owed > 0
          ? `A visa refusal is recorded for this student. Under the refund terms in your fee schedule, ${formatMoney(owed, FEE_CURRENCY_CODE)} is owed after refunds already paid.`
          : 'A visa refusal is recorded for this student. Under the refund terms in your fee schedule, nothing more is owed after refunds already paid.'}
      </p>
    </div>
  );
}
