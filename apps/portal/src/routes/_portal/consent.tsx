import { createFileRoute } from '@tanstack/react-router';
import { PageSkeleton } from '@/components/page-skeleton';
import { PageError } from '@/components/portal-page';
import { noticeQuery } from '@/lib/portal-api';
import { ConsentScreen } from '@/screens/consent';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/consent')({
  head: () => pageHead('nav.consent'),
  loader: ({ context }) => context.queryClient.query({ ...noticeQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-[32rem]', 'h-80']} />,
  errorComponent: PageError,
  component: ConsentScreen,
});
