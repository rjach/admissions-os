import { createFileRoute } from '@tanstack/react-router';
import { PageError, PageSkeleton } from '@/components/portal-page';
import { privacyQuery } from '@/lib/portal-api';
import { PrivacyScreen } from '@/screens/privacy';

export const Route = createFileRoute('/_portal/privacy')({
  loader: ({ context }) => context.queryClient.query({ ...privacyQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-80', 'h-28', 'h-36', 'h-64']} />,
  errorComponent: PageError,
  component: PrivacyScreen,
});
