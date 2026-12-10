import { ListSkeleton, Page, Skeleton } from '@aos/ui';
import type { ReactNode } from 'react';
import { HeaderSkeleton } from '@/components/page-states';

/*
  Route skeletons for the compliance hub. Their own file because route
  skeletons ship in the first download: importing one must not bring a
  compliance screen with it (learning log, 7 December 2026).
*/

const OFFICE_CARDS = 2;

/** `/compliance` while it loads: the office strip, then the flag rows. */
export function BoardSkeleton({ crumbs }: { crumbs: ReactNode }) {
  return (
    <Page crumbs={crumbs}>
      <HeaderSkeleton />
      <div className="grid gap-8">
        <ListSkeleton rows={2} label="Loading the compliance status" />
        <ListSkeleton rows={6} label="Loading the checks" />
      </div>
    </Page>
  );
}

/** `/compliance/licences` while it loads: the pack figure, then one card per office. */
export function OfficesSkeleton({ crumbs }: { crumbs: ReactNode }) {
  return (
    <Page crumbs={crumbs}>
      <HeaderSkeleton />
      <div className="grid gap-8" role="status" aria-label="Loading licences and deposits">
        <Skeleton className="h-28 rounded-lg" />
        {Array.from({ length: OFFICE_CARDS }, (_, index) => (
          <Skeleton key={index} className="h-64 rounded-lg" />
        ))}
      </div>
    </Page>
  );
}

/** One record while it loads: title, then the facts beside the steps. */
export function RecordSkeleton({ crumbs, label }: { crumbs: ReactNode; label: string }) {
  return (
    <Page crumbs={crumbs}>
      <HeaderSkeleton />
      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <Skeleton className="h-64 rounded-lg" />
        <ListSkeleton rows={3} label={label} />
      </div>
    </Page>
  );
}

/** `/compliance/reports` while it loads: the period form, then saved reports. */
export function ReportsSkeleton({ crumbs }: { crumbs: ReactNode }) {
  return (
    <Page crumbs={crumbs}>
      <HeaderSkeleton />
      <div className="grid gap-8">
        <Skeleton className="h-48 rounded-lg" />
        <ListSkeleton rows={3} label="Loading reports" />
      </div>
    </Page>
  );
}
