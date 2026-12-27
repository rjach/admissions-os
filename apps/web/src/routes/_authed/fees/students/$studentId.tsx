import { can, type Role } from '@aos/shared';
import { Button, buttonVariants, Crumb, Page, PageHeader } from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { FilePlus2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { ApplicationRemittances } from '@/components/fees/application-remittances';
import { IssueInvoiceDialog } from '@/components/fees/issue-invoice-dialog';
import { RequestRefundDialog } from '@/components/fees/refund-dialogs';
import { StudentFeesView } from '@/components/fees/student-fees';
import { PageLoading, PageError, PageNoAccess } from '@/components/page-states';
import { RecordNotFoundState } from '@/components/states';
import { ApiError } from '@/lib/api-client';
import { studentFeesQueryOptions } from '@/lib/fees-api';
import { pageHead } from '@/lib/page-title';

const feesCrumb = (
  <Crumb>
    <Link to="/fees">Fees</Link>
  </Crumb>
);
const loadingCrumbs = (
  <>
    {feesCrumb}
    <Crumb current>Student</Crumb>
  </>
);

/**
 * `/fees/students/[id]`: one student's fees and the actions on them. Finance
 * reaches students only here: the name and fee records, never the student record.
 */
export const Route = createFileRoute('/_authed/fees/students/$studentId')({
  head: () => pageHead('Student fees', 'Fees'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'fee.read')) return;
    await context.queryClient.query(studentFeesQueryOptions(params.studentId));
  },
  pendingComponent: () => <PageLoading crumbs={loadingCrumbs} label="Loading fees" />,
  errorComponent: StudentFeesError,
  component: StudentFeesScreen,
});

function StudentFeesError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'not_found') {
    return (
      <Page crumbs={loadingCrumbs}>
        <RecordNotFoundState
          title="This student is not available"
          description="They do not exist, or their fees are not handled by you."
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

function StudentFeesScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'fee.read')) return <PageNoAccess crumbs={loadingCrumbs} />;
  return <StudentFeesBody role={role} />;
}

function StudentFeesBody({ role }: { role: Role }) {
  const { studentId } = Route.useParams();
  const { data: fees } = useSuspenseQuery(studentFeesQueryOptions(studentId));
  const [dialog, setDialog] = useState<'invoice' | 'refund' | null>(null);
  const canIssue = can(role, 'invoice.issue');
  const issueButton = canIssue ? (
    <Button onClick={() => setDialog('invoice')}>
      <FilePlus2 aria-hidden="true" />
      Issue invoice
    </Button>
  ) : null;

  return (
    <Page
      crumbs={
        <>
          {feesCrumb}
          <Crumb current>{fees.student.fullName}</Crumb>
        </>
      }
    >
      <PageHeader
        title={fees.student.fullName}
        description="Invoices, payments received by bank or digital channel, refunds, and remittances to institutions."
        actions={
          <>
            {can(role, 'refund.request') && fees.totals.receivedMinor > 0 ? (
              <Button variant="secondary" onClick={() => setDialog('refund')}>
                <Undo2 aria-hidden="true" />
                Request refund
              </Button>
            ) : null}
            {issueButton}
          </>
        }
      />
      <StudentFeesView studentId={studentId} role={role} emptyAction={issueButton} />
      {can(role, 'remittance.read') && fees.applications.length > 0 ? (
        <ApplicationRemittances
          applications={fees.applications}
          canRecord={can(role, 'remittance.record')}
        />
      ) : null}
      {dialog === 'invoice' ? (
        <IssueInvoiceDialog
          student={fees.student}
          canOverride={can(role, 'fee.override')}
          canSetVatNumber={can(role, 'organisation.update')}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog === 'refund' ? (
        <RequestRefundDialog fees={fees} onClose={() => setDialog(null)} />
      ) : null}
    </Page>
  );
}
