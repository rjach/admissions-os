import { createFileRoute } from '@tanstack/react-router';
import { PageSkeleton } from '@/components/page-skeleton';
import { PageError } from '@/components/portal-page';
import { privacyQuery } from '@/lib/portal-api';
import { PrivacyScreen } from '@/screens/privacy';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/privacy')({
  head: () => pageHead('nav.privacy'),
  loader: ({ context }) => context.queryClient.query({ ...privacyQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-80', 'h-28', 'h-36', 'h-64']} />,
  errorComponent: PageError,
  component: PrivacyScreen,
});
