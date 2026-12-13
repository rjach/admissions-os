import { LoadingState, Page } from '@aos/ui';
import { useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ErrorState, NoAccessState } from '@/components/states';

type PageWidth = 'narrow' | 'default' | 'wide';

/**
 * A screen while its data loads: the frame and breadcrumbs stay, and the
 * content area shows our mark with what is coming. It holds most of the
 * viewport so the footer and the sidebar do not move when the data arrives.
 */
export function PageLoading({
  crumbs,
  label,
  width = 'default',
}: {
  crumbs: ReactNode;
  label: string;
  width?: PageWidth;
}) {
  return (
    <Page crumbs={crumbs} width={width}>
      <LoadingState label={label} size="lg" className="min-h-[60vh]" />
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
