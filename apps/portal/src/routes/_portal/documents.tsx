import { createFileRoute } from '@tanstack/react-router';
import { PageLoading } from '@/components/page-loading';
import { PageError } from '@/components/portal-page';
import { documentsQuery } from '@/lib/portal-api';
import { DocumentsScreen } from '@/screens/documents';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/documents')({
  head: () => pageHead('nav.documents'),
  loader: ({ context }) => context.queryClient.query({ ...documentsQuery, staleTime: 'static' }),
  pendingComponent: () => <PageLoading />,
  errorComponent: PageError,
  component: DocumentsScreen,
});
