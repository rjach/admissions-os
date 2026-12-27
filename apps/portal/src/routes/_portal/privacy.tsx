import { createFileRoute } from '@tanstack/react-router';
import { PageLoading } from '@/components/page-loading';
import { PageError } from '@/components/portal-page';
import { privacyQuery } from '@/lib/portal-api';
import { PrivacyScreen } from '@/screens/privacy';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/privacy')({
  head: () => pageHead('nav.privacy'),
  loader: ({ context }) => context.queryClient.query({ ...privacyQuery, staleTime: 'static' }),
  pendingComponent: () => <PageLoading />,
  errorComponent: PageError,
  component: PrivacyScreen,
});
