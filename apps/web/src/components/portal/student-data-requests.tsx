import { ListSkeleton, Section } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { studentDataRequestsQueryOptions } from '@/lib/portal-api';
import { DataRequestRows } from './data-request-rows';

/** The student's correction and deletion requests, for the owner to decide. */
export function StudentDataRequests({ studentId }: { studentId: string }) {
  const query = useInfiniteQuery(studentDataRequestsQueryOptions(studentId));
  return (
    <Section
      title="Data requests"
      description="Corrections and deletions the student asked for from the portal. Deciding records your decision; nothing is changed or deleted automatically."
      card={false}
    >
      {query.isPending ? (
        <ListSkeleton rows={2} label="Loading data requests" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.pages[0]?.items.length ? (
        <>
          <DataRequestRows
            requests={query.data.pages.flatMap((page) => page.items)}
            linkToStudent={false}
          />
          <ShowMore {...query} failedText="Could not load more data requests. Try again." />
        </>
      ) : (
        <NoRecordsState
          title="No data requests"
          description="If the student asks from the portal for their data to be corrected or deleted, the request appears here."
        />
      )}
    </Section>
  );
}
