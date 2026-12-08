import { createFileRoute } from '@tanstack/react-router';
import { PageError, PageSkeleton } from '@/components/portal-page';
import { paymentsQuery } from '@/lib/portal-api';
import { PaymentsScreen } from '@/screens/payments';

export const Route = createFileRoute('/_portal/payments')({
  loader: ({ context }) => context.queryClient.query({ ...paymentsQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-12', 'h-24', 'h-48', 'h-32']} />,
  errorComponent: PageError,
  component: PaymentsScreen,
});
