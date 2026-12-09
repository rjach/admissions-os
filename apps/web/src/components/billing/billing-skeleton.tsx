import { ListSkeleton, Page, Skeleton } from '@aos/ui';
import type { ReactNode } from 'react';
import { HeaderSkeleton } from '@/components/page-states';

/*
  The billing screens while they load. Imports only @aos/ui and the page
  skeletons: a route's pendingComponent stays in the first download, and so
  does everything its file imports (learning log, 7 December 2026).
*/

/** The billing page: plan facts, usage, then the invoice list. */
export function BillingPageSkeleton({ crumbs }: { crumbs: ReactNode }) {
  return (
    <Page crumbs={crumbs}>
      <HeaderSkeleton />
      <div role="status" aria-label="Loading billing" className="grid gap-8">
        <div className="bg-card shadow-raised grid gap-3 rounded-lg p-4">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="grid grid-cols-[minmax(8rem,40%)_1fr] gap-4">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-3.5 w-40 max-w-full" />
            </div>
          ))}
        </div>
        <ListSkeleton rows={3} label="Loading invoices" />
      </div>
    </Page>
  );
}

/** One invoice as it prints. */
export function BillingInvoiceSkeleton({ crumbs }: { crumbs: ReactNode }) {
  return (
    <Page crumbs={crumbs}>
      <HeaderSkeleton />
      <div role="status" aria-label="Loading the invoice">
        <Skeleton className="h-[32rem] rounded-lg" />
      </div>
    </Page>
  );
}
