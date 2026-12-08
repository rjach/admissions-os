import { createFileRoute } from '@tanstack/react-router';
import { PageError, PageSkeleton } from '@/components/portal-page';
import { documentsQuery } from '@/lib/portal-api';
import { DocumentsScreen } from '@/screens/documents';

export const Route = createFileRoute('/_portal/documents')({
  loader: ({ context }) => context.queryClient.query({ ...documentsQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-96']} />,
  errorComponent: PageError,
  component: DocumentsScreen,
});
