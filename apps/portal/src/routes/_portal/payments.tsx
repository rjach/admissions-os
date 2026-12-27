import { createFileRoute } from '@tanstack/react-router';
import { PageLoading } from '@/components/page-loading';
import { PageError } from '@/components/portal-page';
import { paymentsQuery } from '@/lib/portal-api';
import { PaymentsScreen } from '@/screens/payments';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/payments')({
  head: () => pageHead('nav.payments'),
  loader: ({ context }) => context.queryClient.query({ ...paymentsQuery, staleTime: 'static' }),
  pendingComponent: () => <PageLoading />,
  errorComponent: PageError,
  component: PaymentsScreen,
});
