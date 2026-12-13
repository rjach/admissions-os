import { createFileRoute } from '@tanstack/react-router';
import { PageLoading } from '@/components/page-loading';
import { PageError } from '@/components/portal-page';
import { applicationsQuery } from '@/lib/portal-api';
import { ApplicationsScreen } from '@/screens/applications';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/applications')({
  head: () => pageHead('nav.applications'),
  loader: ({ context }) => context.queryClient.query({ ...applicationsQuery, staleTime: 'static' }),
  pendingComponent: () => <PageLoading />,
  errorComponent: PageError,
  component: ApplicationsScreen,
});
