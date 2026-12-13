import { createFileRoute } from '@tanstack/react-router';
import { PageSkeleton } from '@/components/page-skeleton';
import { PageError } from '@/components/portal-page';
import { sponsorListQuery } from '@/lib/portal-api';
import { SponsorListScreen } from '@/screens/sponsor-list';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/sponsor-list')({
  head: () => pageHead('sponsorList.title'),
  loader: ({ context }) => context.queryClient.query({ ...sponsorListQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-48', 'h-48']} />,
  errorComponent: PageError,
  component: SponsorListScreen,
});
