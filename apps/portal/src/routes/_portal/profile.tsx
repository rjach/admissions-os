import { createFileRoute } from '@tanstack/react-router';
import { PageSkeleton } from '@/components/page-skeleton';
import { PageError } from '@/components/portal-page';
import { profileQuery } from '@/lib/portal-api';
import { ProfileScreen } from '@/screens/profile';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/profile')({
  head: () => pageHead('nav.profile'),
  loader: ({ context }) => context.queryClient.query({ ...profileQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-60', 'h-48', 'h-48']} />,
  errorComponent: PageError,
  component: ProfileScreen,
});
