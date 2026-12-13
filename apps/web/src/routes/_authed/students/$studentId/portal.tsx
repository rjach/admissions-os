import { can } from '@aos/shared';
import { ListLoading } from '@aos/ui';
import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { ConsentSummary } from '@/components/portal/consent-summary';
import { PortalAccess } from '@/components/portal/portal-access';
import { StudentDataRequests } from '@/components/portal/student-data-requests';
import { ErrorState } from '@/components/states';
import { portalStatusQueryOptions, studentDataRequestsQueryOptions } from '@/lib/portal-api';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { studentQueryOptions } from '@/lib/students-api';
import { pageHead } from '@/lib/page-title';

/**
 * Portal: the student's portal account, their consent, and (for the owner)
 * their correction and deletion requests. Release 1, area 8.
 */
export const Route = createFileRoute('/_authed/students/$studentId/portal')({
  head: () => pageHead('Portal', 'Student'),
  codeSplitGroupings: [['loader'], ['component']],
  loader: ({ context, params }) => {
    // Not waited for: each region shows its own loading state meanwhile.
    void context.queryClient
      .query(portalStatusQueryOptions(params.studentId))
      .catch(ignorePrefetchFailure);
    if (can(context.session.role, 'data_request.manage')) {
      void context.queryClient
        .infiniteQuery(studentDataRequestsQueryOptions(params.studentId))
        .catch(ignorePrefetchFailure);
    }
  },
  component: StudentPortal,
});

function StudentPortal() {
  const { studentId } = Route.useParams();
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const { data: student } = useSuspenseQuery(studentQueryOptions(studentId));
  const status = useQuery(portalStatusQueryOptions(studentId));
  return (
    <div className="grid gap-8">
      {status.isPending ? (
        <div className="grid gap-8">
          <ListLoading rows={2} label="Loading portal access" />
          <ListLoading rows={4} label="Loading consent" />
        </div>
      ) : status.isError ? (
        <ErrorState error={status.error} onRetry={() => void status.refetch()} />
      ) : (
        <>
          <PortalAccess
            student={student}
            account={status.data.account}
            signInUrl={status.data.signInUrl}
            role={role}
            now={new Date()}
          />
          <ConsentSummary studentId={studentId} status={status.data} role={role} />
        </>
      )}
      {can(role, 'data_request.manage') ? <StudentDataRequests studentId={studentId} /> : null}
    </div>
  );
}
