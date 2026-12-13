import { createFileRoute } from '@tanstack/react-router';
import { PageSkeleton } from '@/components/page-skeleton';
import { PageError } from '@/components/portal-page';
import { applicationsQuery } from '@/lib/portal-api';
import { ApplicationsScreen } from '@/screens/applications';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/applications')({
  head: () => pageHead('nav.applications'),
  loader: ({ context }) => context.queryClient.query({ ...applicationsQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-64']} />,
  errorComponent: PageError,
  component: ApplicationsScreen,
});
