import { createFileRoute } from '@tanstack/react-router';
import { PageSkeleton } from '@/components/page-skeleton';
import { PageError } from '@/components/portal-page';
import { homeQuery } from '@/lib/portal-api';
import { HomeScreen } from '@/screens/home';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/home')({
  head: () => pageHead('nav.home'),
  loader: ({ context }) => context.queryClient.query({ ...homeQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-36', 'h-24', 'h-48']} />,
  errorComponent: PageError,
  component: HomeScreen,
});
