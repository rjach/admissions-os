import { can } from '@aos/shared';
import { buttonVariants } from '@aos/ui';
import { createFileRoute, Link, useRouter } from '@tanstack/react-router';
import { ConversationThread } from '@/components/inbox/conversation-thread';
import { ThreadSkeleton } from '@/components/inbox/inbox-skeletons';
import { ErrorState, NoAccessState, RecordNotFoundState } from '@/components/states';
import { ApiError } from '@/lib/api-client';
import {
  conversationMessagesQueryOptions,
  conversationQueryOptions,
  inboxFiltersOf,
} from '@/lib/inbox-api';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { pageHead } from '@/lib/page-title';

/**
 * `/inbox/:conversationId`: one conversation, beside the list on a wide
 * screen. Reading it marks it read only once it is open, never in the loader.
 */
export const Route = createFileRoute('/_authed/inbox/$conversationId')({
  head: () => pageHead('Conversation', 'Inbox'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'inbox.read')) return;
    void context.queryClient
      .infiniteQuery(conversationMessagesQueryOptions(params.conversationId))
      .catch(ignorePrefetchFailure);
    await context.queryClient.query(conversationQueryOptions(params.conversationId));
  },
  pendingComponent: ThreadSkeleton,
  errorComponent: ThreadError,
  component: ThreadScreen,
});

function ThreadError({ error }: { error: unknown }) {
  const router = useRouter();
  if (error instanceof ApiError && error.code === 'not_found') {
    return (
      <RecordNotFoundState
        title="This conversation is not available"
        description="It does not exist, or it is not one you can see. Counsellors see the conversations assigned to them, unassigned ones and those of their students and enquiries. Documentation officers see those of students in their offices."
        action={
          <Link to="/inbox" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
            Back to the inbox
          </Link>
        }
      />
    );
  }
  return <ErrorState error={error} onRetry={() => void router.invalidate()} />;
}

function ThreadScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const { conversationId } = Route.useParams();
  const filters = inboxFiltersOf(Route.useSearch());
  if (!can(role, 'inbox.read')) return <NoAccessState />;
  return (
    <ConversationThread
      key={conversationId}
      conversationId={conversationId}
      role={role}
      filters={filters}
    />
  );
}
