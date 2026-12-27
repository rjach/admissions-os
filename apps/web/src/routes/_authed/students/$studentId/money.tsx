import { can } from '@aos/shared';
import { buttonVariants, Section } from '@aos/ui';
import { createFileRoute, Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { StudentFeesView } from '@/components/fees/student-fees';
import { StudentFeesLoading } from '@/components/fees/student-fees-loading';
import { ErrorState, NoAccessState } from '@/components/states';
import { studentFeesQueryOptions } from '@/lib/fees-api';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { pageHead } from '@/lib/page-title';

/**
 * Money: the student's fees, read-only. Issuing, payments, voids and refunds
 * happen on the student's page under Fees, which this links to for roles that
 * may act there.
 */
export const Route = createFileRoute('/_authed/students/$studentId/money')({
  head: () => pageHead('Money', 'Student'),
  codeSplitGroupings: [['loader'], ['component']],
  loader: ({ context, params }) => {
    if (!can(context.session.role, 'fee.read')) return;
    // Not waited for: the tab shows its own loading state meanwhile.
    void context.queryClient
      .query(studentFeesQueryOptions(params.studentId))
      .catch(ignorePrefetchFailure);
  },
  pendingComponent: StudentFeesLoading,
  errorComponent: ({ error, reset }) => <ErrorState error={error} onRetry={reset} />,
  component: StudentMoney,
});

function StudentMoney() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const { studentId } = Route.useParams();
  if (!can(role, 'fee.read')) return <NoAccessState />;
  const canAct = can(role, 'invoice.issue');
  const openFees = canAct ? (
    <Link
      to="/fees/students/$studentId"
      params={{ studentId }}
      className={buttonVariants({ variant: 'secondary', size: 'sm' })}
    >
      Open in Fees
      <ArrowRight aria-hidden="true" />
    </Link>
  ) : null;
  return (
    <Section
      title="Fees"
      description={
        canAct
          ? 'Invoices, payments received and refunds. Issue invoices and record payments in Fees.'
          : 'Invoices, payments received and refunds for this student.'
      }
      actions={openFees}
      card={false}
    >
      <StudentFeesView
        studentId={studentId}
        role={null}
        {...(openFees ? { emptyAction: openFees } : {})}
      />
    </Section>
  );
}
