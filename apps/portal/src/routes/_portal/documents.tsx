import { createFileRoute } from '@tanstack/react-router';
import { PageSkeleton } from '@/components/page-skeleton';
import { PageError } from '@/components/portal-page';
import { documentsQuery } from '@/lib/portal-api';
import { DocumentsScreen } from '@/screens/documents';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/documents')({
  head: () => pageHead('nav.documents'),
  loader: ({ context }) => context.queryClient.query({ ...documentsQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-96']} />,
  errorComponent: PageError,
  component: DocumentsScreen,
});
