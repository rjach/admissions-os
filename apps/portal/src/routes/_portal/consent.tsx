import { createFileRoute } from '@tanstack/react-router';
import { PageLoading } from '@/components/page-loading';
import { PageError } from '@/components/portal-page';
import { noticeQuery } from '@/lib/portal-api';
import { ConsentScreen } from '@/screens/consent';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/consent')({
  head: () => pageHead('nav.consent'),
  loader: ({ context }) => context.queryClient.query({ ...noticeQuery, staleTime: 'static' }),
  pendingComponent: () => <PageLoading />,
  errorComponent: PageError,
  component: ConsentScreen,
});
