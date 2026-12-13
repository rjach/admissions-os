import { ListSkeleton, Page, Skeleton } from '@aos/ui';
import { useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ErrorState, NoAccessState } from '@/components/states';

type PageWidth = 'narrow' | 'default' | 'wide';

/** The title block while it loads: the same height as a PageHeader with a description. */
export function HeaderSkeleton() {
  return (
    <div className="mb-8 grid gap-2.5" aria-hidden="true">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-4 w-72 max-w-full opacity-70" />
    </div>
  );
}

/** A list screen while it loads: title, a row of filters, then rows. */
export function ListPageSkeleton({
  crumbs,
  label,
  filters = 0,
  width = 'default',
}: {
  crumbs: ReactNode;
  label: string;
  filters?: number;
  width?: PageWidth;
}) {
  return (
    <Page crumbs={crumbs} width={width}>
      <HeaderSkeleton />
      {filters > 0 ? (
        <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:flex" aria-hidden="true">
          {Array.from({ length: filters }, (_, index) => (
            <Skeleton key={index} className="h-(--control-h) lg:w-48" />
          ))}
        </div>
      ) : null}
      <ListSkeleton rows={6} label={label} />
    </Page>
  );
}

/** A form screen while it loads: title, then label and field pairs. */
export function FormPageSkeleton({
  crumbs,
  label,
  fields = 3,
}: {
  crumbs: ReactNode;
  label: string;
  fields?: number;
}) {
  return (
    <Page crumbs={crumbs} width="narrow">
      <HeaderSkeleton />
      <div
        role="status"
        aria-label={label}
        className="bg-card shadow-raised grid gap-5 rounded-lg p-6"
      >
        {Array.from({ length: fields }, (_, index) => (
          <div key={index} className="grid gap-2">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-(--control-h)" />
          </div>
        ))}
      </div>
    </Page>
  );
}

/** A screen whose data failed to load. Retrying runs the route's loader again. */
export function PageError({
  crumbs,
  error,
  width,
}: {
  crumbs: ReactNode;
  error: unknown;
  width?: PageWidth;
}) {
  const router = useRouter();
  return (
    <Page crumbs={crumbs} {...(width ? { width } : {})}>
      <ErrorState error={error} onRetry={() => void router.invalidate()} headingLevel={1} />
    </Page>
  );
}

/** A screen the person's role cannot use. Nothing was requested from the API. */
export function PageNoAccess({ crumbs }: { crumbs: ReactNode }) {
  return (
    <Page crumbs={crumbs}>
      <NoAccessState headingLevel={1} />
    </Page>
  );
}
