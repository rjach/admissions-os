import { createFileRoute } from '@tanstack/react-router';
import { PageError, PageSkeleton } from '@/components/portal-page';
import { messagesQuery } from '@/lib/portal-api';
import { HelpScreen } from '@/screens/help';

export const Route = createFileRoute('/_portal/help')({
  loader: ({ context }) =>
    context.queryClient.infiniteQuery({ ...messagesQuery, staleTime: 'static' }),
  pendingComponent: () => <PageSkeleton blocks={['h-64', 'h-28', 'h-48']} />,
  errorComponent: PageError,
  component: HelpScreen,
});
