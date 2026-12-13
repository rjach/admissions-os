import { can } from '@aos/shared';
import { buttonVariants, Crumb, formatIsoDate, Page, PageHeader, Skeleton } from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { HeaderSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { PrintableDocument, PrintButton } from '@/components/fees/printable';
import { RecordNotFoundState } from '@/components/states';
import { ApiError } from '@/lib/api-client';
import { receiptQueryOptions } from '@/lib/fees-api';
import { FEE_CURRENCY_CODE, PAYMENT_CHANNEL_LABELS } from '@/lib/fees-labels';
import { formatDate } from '@/lib/format';
import { formatMoney } from '@/lib/money';
import { pageHead } from '@/lib/page-title';

const feesCrumb = (
  <Crumb>
    <Link to="/fees">Fees</Link>
  </Crumb>
);
const loadingCrumbs = (
  <>
    {feesCrumb}
    <Crumb current>Receipt</Crumb>
  </>
);

/** `/fees/receipts/[id]`: one receipt as it prints: amount, channel and reference. */
export const Route = createFileRoute('/_authed/fees/receipts/$receiptId')({
  head: () => pageHead('Receipt', 'Fees'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'fee.read')) return;
    await context.queryClient.query(receiptQueryOptions(params.receiptId));
  },
  pendingComponent: () => (
    <Page crumbs={loadingCrumbs}>
      <HeaderSkeleton />
      <Skeleton className="h-96 rounded-lg" />
    </Page>
  ),
  errorComponent: ReceiptError,
  component: ReceiptScreen,
});

function ReceiptError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'not_found') {
    return (
      <Page crumbs={loadingCrumbs}>
        <RecordNotFoundState
          title="This receipt is not available"
          description="It does not exist, or it is for a student whose fees you do not handle."
          action={
            <Link to="/fees" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              Back to fees
            </Link>
          }
        />
      </Page>
    );
  }
  return <PageError crumbs={loadingCrumbs} error={error} />;
}

function ReceiptScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'fee.read')) return <PageNoAccess crumbs={loadingCrumbs} />;
  return <ReceiptBody />;
}

function ReceiptBody() {
  const { receiptId } = Route.useParams();
  const { data: receipt } = useSuspenseQuery(receiptQueryOptions(receiptId));
  return (
    <Page
      crumbs={
        <>
          {feesCrumb}
          <Crumb current>{receipt.number}</Crumb>
        </>
      }
    >
      <div className="print:hidden">
        <PageHeader
          title={receipt.number}
          description="Print it or save it as a PDF from the print dialog."
          actions={<PrintButton />}
        />
      </div>
      <PrintableDocument
        kind="Receipt"
        number={receipt.number}
        issuer={receipt.issuer}
        facts={[
          { label: 'Received from', value: receipt.student.fullName },
          { label: 'Against invoice', value: receipt.invoiceNumber },
          { label: 'Paid on', value: formatIsoDate(receipt.paidOn) },
          { label: 'Channel', value: PAYMENT_CHANNEL_LABELS[receipt.channel] },
          { label: 'Bank or transaction reference', value: receipt.bankReference },
          { label: 'Recorded by', value: receipt.recordedBy?.name ?? 'A former colleague' },
        ]}
        voidRecord={
          receipt.void
            ? { reason: receipt.void.reason, on: formatDate(receipt.void.voidedAt) }
            : null
        }
      >
        <div className="flex items-baseline justify-between gap-4 border-y py-4">
          <span className="text-[13px] font-medium">Amount received</span>
          <span className="tabular text-lg font-semibold">
            {formatMoney(receipt.amountMinor, FEE_CURRENCY_CODE)}
          </span>
        </div>
      </PrintableDocument>
    </Page>
  );
}
