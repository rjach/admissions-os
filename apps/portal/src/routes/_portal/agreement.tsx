import { createFileRoute } from '@tanstack/react-router';
import { PageLoading } from '@/components/page-loading';
import { PageError } from '@/components/portal-page';
import { agreementQuery } from '@/lib/portal-api';
import { AgreementScreen } from '@/screens/agreement';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/agreement')({
  head: () => pageHead('nav.agreement'),
  loader: ({ context }) => context.queryClient.query({ ...agreementQuery, staleTime: 'static' }),
  pendingComponent: () => <PageLoading />,
  errorComponent: PageError,
  component: AgreementScreen,
});
