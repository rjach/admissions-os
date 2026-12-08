import { createFileRoute } from '@tanstack/react-router';
import { PageError, PageSkeleton } from '@/components/portal-page';
import { applicationsQuery } from '@/lib/portal-api';
import { ApplicationsScreen } from '@/screens/applications';

export const Route = createFileRoute('/_portal/applications')({
  loader: ({ context }) => context.queryClient.query({ ...applicationsQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-64']} />,
  errorComponent: PageError,
  component: ApplicationsScreen,
});
