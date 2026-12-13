import { can } from '@aos/shared';
import { buttonVariants, Crumb, Page, PageHeader } from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { BillingInvoiceSkeleton } from '@/components/billing/billing-skeleton';
import { PlatformInvoice } from '@/components/billing/platform-invoice';
import { PrintButton } from '@/components/fees/printable';
import { PageError, PageNoAccess } from '@/components/page-states';
import { RecordNotFoundState } from '@/components/states';
import { ApiError } from '@/lib/api-client';
import { billingInvoiceQueryOptions } from '@/lib/billing-api';
import { PAYMENT_STATUS_LABELS } from '@/lib/billing-labels';
import { pageHead } from '@/lib/page-title';

const billingCrumbs = (
  <>
    <Crumb>Settings</Crumb>
    <Crumb>
      <Link to="/settings/billing">Billing</Link>
    </Crumb>
  </>
);
const loadingCrumbs = (
  <>
    {billingCrumbs}
    <Crumb current>Invoice</Crumb>
  </>
);

/** `/settings/billing/invoices/[id]`: one of our invoices to the organisation, as it prints. */
export const Route = createFileRoute('/_authed/settings/billing/invoices/$invoiceId')({
  head: () => pageHead('Billing invoice', 'Settings'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'billing.read')) return;
    await context.queryClient.query(billingInvoiceQueryOptions(params.invoiceId));
  },
  pendingComponent: () => <BillingInvoiceSkeleton crumbs={loadingCrumbs} />,
  errorComponent: BillingInvoiceError,
  component: BillingInvoiceScreen,
});

function BillingInvoiceError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'not_found') {
    return (
      <Page crumbs={loadingCrumbs}>
        <RecordNotFoundState
          title="This invoice is not available"
          description="It does not exist, or it is not one of your organisation’s invoices."
          action={
            <Link
              to="/settings/billing"
              className={buttonVariants({ variant: 'secondary', size: 'sm' })}
            >
              Back to billing
            </Link>
          }
        />
      </Page>
    );
  }
  return <PageError crumbs={loadingCrumbs} error={error} />;
}

function BillingInvoiceScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'billing.read')) return <PageNoAccess crumbs={loadingCrumbs} />;
  return <BillingInvoiceBody />;
}

function BillingInvoiceBody() {
  const { invoiceId } = Route.useParams();
  const { data: invoice } = useSuspenseQuery(billingInvoiceQueryOptions(invoiceId));
  const number = invoice.number ?? 'Invoice';
  return (
    <Page
      crumbs={
        <>
          {billingCrumbs}
          <Crumb current>{number}</Crumb>
        </>
      }
    >
      <div className="print:hidden">
        <PageHeader
          title={number}
          description={`${PAYMENT_STATUS_LABELS[invoice.paymentStatus]}. Print it or save it as a PDF from the print dialog.`}
          actions={<PrintButton />}
        />
      </div>
      <PlatformInvoice invoice={invoice} />
    </Page>
  );
}
