import { createFileRoute } from '@tanstack/react-router';
import { PageError, PageSkeleton } from '@/components/portal-page';
import { profileQuery } from '@/lib/portal-api';
import { ProfileScreen } from '@/screens/profile';

export const Route = createFileRoute('/_portal/profile')({
  loader: ({ context }) => context.queryClient.query({ ...profileQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-60', 'h-48', 'h-48']} />,
  errorComponent: PageError,
  component: ProfileScreen,
});
