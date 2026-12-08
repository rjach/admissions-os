import { createFileRoute } from '@tanstack/react-router';
import { PageError, PageSkeleton } from '@/components/portal-page';
import { sponsorListQuery } from '@/lib/portal-api';
import { SponsorListScreen } from '@/screens/sponsor-list';

export const Route = createFileRoute('/_portal/sponsor-list')({
  loader: ({ context }) => context.queryClient.query({ ...sponsorListQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-48', 'h-48']} />,
  errorComponent: PageError,
  component: SponsorListScreen,
});
