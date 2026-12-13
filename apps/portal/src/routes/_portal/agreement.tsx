import { createFileRoute } from '@tanstack/react-router';
import { PageSkeleton } from '@/components/page-skeleton';
import { PageError } from '@/components/portal-page';
import { agreementQuery } from '@/lib/portal-api';
import { AgreementScreen } from '@/screens/agreement';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/agreement')({
  head: () => pageHead('nav.agreement'),
  loader: ({ context }) => context.queryClient.query({ ...agreementQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-[28rem]', 'h-56']} />,
  errorComponent: PageError,
  component: AgreementScreen,
});
