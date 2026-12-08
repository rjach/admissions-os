import { createFileRoute } from '@tanstack/react-router';
import { PageError, PageSkeleton } from '@/components/portal-page';
import { agreementQuery } from '@/lib/portal-api';
import { AgreementScreen } from '@/screens/agreement';

export const Route = createFileRoute('/_portal/agreement')({
  loader: ({ context }) => context.queryClient.query({ ...agreementQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-[28rem]', 'h-56']} />,
  errorComponent: PageError,
  component: AgreementScreen,
});
