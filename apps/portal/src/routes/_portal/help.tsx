import { createFileRoute } from '@tanstack/react-router';
import { PageLoading } from '@/components/page-loading';
import { PageError } from '@/components/portal-page';
import { messagesQuery } from '@/lib/portal-api';
import { HelpScreen } from '@/screens/help';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/help')({
  head: () => pageHead('nav.help'),
  loader: ({ context }) =>
    context.queryClient.infiniteQuery({ ...messagesQuery, staleTime: 'static' }),
  pendingComponent: () => <PageLoading />,
  errorComponent: PageError,
  component: HelpScreen,
});
