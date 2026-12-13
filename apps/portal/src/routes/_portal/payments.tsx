import { createFileRoute } from '@tanstack/react-router';
import { PageSkeleton } from '@/components/page-skeleton';
import { PageError } from '@/components/portal-page';
import { paymentsQuery } from '@/lib/portal-api';
import { PaymentsScreen } from '@/screens/payments';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/payments')({
  head: () => pageHead('nav.payments'),
  loader: ({ context }) => context.queryClient.query({ ...paymentsQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-12', 'h-24', 'h-48', 'h-32']} />,
  errorComponent: PageError,
  component: PaymentsScreen,
});
