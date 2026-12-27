import { createFileRoute } from '@tanstack/react-router';
import { PageLoading } from '@/components/page-loading';
import { PageError } from '@/components/portal-page';
import { homeQuery } from '@/lib/portal-api';
import { HomeScreen } from '@/screens/home';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/home')({
  head: () => pageHead('nav.home'),
  loader: ({ context }) => context.queryClient.query({ ...homeQuery, staleTime: 'static' }),
  pendingComponent: () => <PageLoading />,
  errorComponent: PageError,
  component: HomeScreen,
});
