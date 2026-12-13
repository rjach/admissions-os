import { can, type Invoice } from '@aos/shared';
import { buttonVariants, Crumb, formatIsoDate, Page, PageHeader, Skeleton } from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { HeaderSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { PrintableDocument, PrintButton } from '@/components/fees/printable';
import { RecordNotFoundState } from '@/components/states';
import { ApiError } from '@/lib/api-client';
import { invoiceQueryOptions } from '@/lib/fees-api';
import {
  FEE_CURRENCY_CODE,
  formatBasisPoints,
  INVOICE_STATUS_LABELS,
  PAYMENT_CHANNEL_LABELS,
} from '@/lib/fees-labels';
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
    <Crumb current>Invoice</Crumb>
  </>
);
const CELL = 'px-3 py-2 text-right tabular';
const HEAD = 'text-muted-foreground px-3 py-2 text-right text-xs font-medium';

/** `/fees/invoices/[id]`: one invoice as it prints, with its lines, VAT, totals and payments. */
export const Route = createFileRoute('/_authed/fees/invoices/$invoiceId')({
  head: () => pageHead('Invoice', 'Fees'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'fee.read')) return;
    await context.queryClient.query(invoiceQueryOptions(params.invoiceId));
  },
  pendingComponent: () => (
    <Page crumbs={loadingCrumbs}>
      <HeaderSkeleton />
      <Skeleton className="h-[32rem] rounded-lg" />
    </Page>
  ),
  errorComponent: InvoiceError,
  component: InvoiceScreen,
});

function InvoiceError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'not_found') {
    return (
      <Page crumbs={loadingCrumbs}>
        <RecordNotFoundState
          title="This invoice is not available"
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

function InvoiceScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'fee.read')) return <PageNoAccess crumbs={loadingCrumbs} />;
  return <InvoiceBody />;
}

function money(minor: number): string {
  return formatMoney(minor, FEE_CURRENCY_CODE);
}

function InvoiceBody() {
  const { invoiceId } = Route.useParams();
  const { data: invoice } = useSuspenseQuery(invoiceQueryOptions(invoiceId));
  return (
    <Page
      crumbs={
        <>
          {feesCrumb}
          <Crumb current>{invoice.number}</Crumb>
        </>
      }
    >
      <div className="print:hidden">
        <PageHeader
          title={invoice.number}
          description={`${INVOICE_STATUS_LABELS[invoice.paymentStatus]}. Print it or save it as a PDF from the print dialog.`}
          actions={<PrintButton />}
        />
      </div>
      <PrintableDocument
        kind="Invoice"
        number={invoice.number}
        issuer={invoice.issuer}
        facts={[
          { label: 'Date', value: formatDate(invoice.issuedAt) },
          { label: 'Student', value: invoice.student.fullName },
          { label: 'Issued by', value: invoice.issuedBy?.name ?? 'A former colleague' },
          { label: 'Status', value: INVOICE_STATUS_LABELS[invoice.paymentStatus] },
        ]}
        voidRecord={
          invoice.void
            ? { reason: invoice.void.reason, on: formatDate(invoice.void.voidedAt) }
            : null
        }
      >
        <InvoiceLines invoice={invoice} />
        <InvoicePayments invoice={invoice} />
      </PrintableDocument>
    </Page>
  );
}

function InvoiceLines({ invoice }: { invoice: Invoice }) {
  return (
    <div className="grid gap-3">
      {/* `relative`: anything absolute inside stays clipped by the strip (L-009). */}
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[28rem] text-[13px]">
          <caption className="sr-only">Fees on this invoice</caption>
          <thead className="border-b">
            <tr>
              <th scope="col" className={`${HEAD} text-left`}>
                Fee
              </th>
              <th scope="col" className={HEAD}>
                Amount
              </th>
              <th scope="col" className={HEAD}>
                VAT
              </th>
              <th scope="col" className={HEAD}>
                Total
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {invoice.lines.map((line, index) => (
              <tr key={`${line.scheduleItemId}-${String(index)}`}>
                <td className="px-3 py-2 break-words">{line.name}</td>
                <td className={CELL}>{money(line.amountMinor)}</td>
                <td className={CELL}>{money(line.vatMinor)}</td>
                <td className={CELL}>{money(line.totalMinor)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t">
            <tr>
              <th scope="row" colSpan={3} className={HEAD}>
                Subtotal
              </th>
              <td className={CELL}>{money(invoice.subtotalMinor)}</td>
            </tr>
            <tr>
              <th scope="row" colSpan={3} className={HEAD}>
                {invoice.vat ? `VAT at ${formatBasisPoints(invoice.vat.rateBasisPoints)}` : 'VAT'}
              </th>
              <td className={CELL}>{money(invoice.vatMinor)}</td>
            </tr>
            <tr>
              <th
                scope="row"
                colSpan={3}
                className="px-3 py-2 text-right text-[13px] font-semibold"
              >
                Total
              </th>
              <td className={`${CELL} font-semibold`}>{money(invoice.totalMinor)}</td>
            </tr>
            <tr>
              <th scope="row" colSpan={3} className={HEAD}>
                Received
              </th>
              <td className={CELL}>{money(invoice.receivedMinor)}</td>
            </tr>
            <tr>
              <th scope="row" colSpan={3} className={HEAD}>
                Outstanding
              </th>
              <td className={CELL}>{money(invoice.outstandingMinor)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {invoice.vat ? (
        <p className="text-muted-foreground text-xs">
          {`VAT rate from the ${invoice.vat.packCode} country pack, version ${invoice.vat.packVersion}, as it was when the invoice was issued.`}
        </p>
      ) : null}
      {invoice.lines.some((line) => line.overrideReason) ? (
        <ul className="text-muted-foreground grid gap-1 text-xs print:hidden">
          {invoice.lines
            .filter((line) => line.overrideReason)
            .map((line, index) => (
              <li key={`${line.scheduleItemId}-${String(index)}`}>
                {`${line.name}: amount differs from the schedule. Reason: ${line.overrideReason ?? ''}`}
              </li>
            ))}
        </ul>
      ) : null}
    </div>
  );
}

function InvoicePayments({ invoice }: { invoice: Invoice }) {
  if (invoice.receipts.length === 0) return null;
  return (
    <div className="grid gap-2">
      <h2 className="text-[13px] font-medium">Payments received</h2>
      <ul className="divide-y text-[13px]">
        {invoice.receipts.map((receipt) => (
          <li key={receipt.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <Link
              to="/fees/receipts/$receiptId"
              params={{ receiptId: receipt.id }}
              className="text-primary-ink tabular hover:underline"
            >
              {receipt.number}
            </Link>
            <span className="text-muted-foreground tabular flex-1">
              {`${formatIsoDate(receipt.paidOn)} · ${PAYMENT_CHANNEL_LABELS[receipt.channel]}${receipt.state === 'void' ? ' · Void' : ''}`}
            </span>
            <span className="tabular">{money(receipt.amountMinor)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
