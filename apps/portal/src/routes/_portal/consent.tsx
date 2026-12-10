import { createFileRoute } from '@tanstack/react-router';
import { PageError, PageSkeleton } from '@/components/portal-page';
import { noticeQuery } from '@/lib/portal-api';
import { ConsentScreen } from '@/screens/consent';

export const Route = createFileRoute('/_portal/consent')({
  loader: ({ context }) => context.queryClient.query({ ...noticeQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-[32rem]', 'h-80']} />,
  errorComponent: PageError,
  component: ConsentScreen,
});
