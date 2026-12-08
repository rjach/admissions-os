import { type ConversationListItem } from '@aos/shared';
import { Badge, Button, cn } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { FileText } from 'lucide-react';
import { RecordList, ShowMore } from '@/components/record-list';
import { AllDoneState, ErrorState, NoRecordsState } from '@/components/states';
import { formatDateTime } from '@/lib/format';
import { conversationListQueryOptions, type ConversationFilters } from '@/lib/inbox-api';
import { ConversationListSkeleton } from './inbox-skeletons';

/** Who the contact is, as best we know: the linked record's name, else their WhatsApp name, else the number. */
export function contactNameOf(conversation: ConversationListItem): string {
  return conversation.link?.name ?? conversation.profileName ?? conversation.contactPhone;
}

function unreadText(count: number): string {
  return count === 1 ? '1 unread' : `${String(count)} unread`;
}

function ConversationRow({
  conversation,
  filters,
}: {
  conversation: ConversationListItem;
  filters: ConversationFilters;
}) {
  const unread = conversation.unreadCount > 0;
  return (
    <li className="[contain-intrinsic-size:auto_72px] [content-visibility:auto]">
      <Link
        to="/inbox/$conversationId"
        params={{ conversationId: conversation.id }}
        search={filters}
        className="hover:bg-accent/60 focus-visible:ring-ring/40 flex gap-3 px-4 py-3 outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
        activeProps={{ className: 'bg-accent' }}
      >
        <div className="grid min-w-0 flex-1 gap-1">
          <div className="flex items-center justify-between gap-2">
            <p className={cn('truncate text-sm', unread ? 'font-semibold' : 'font-medium')}>
              {contactNameOf(conversation)}
            </p>
            <time
              dateTime={conversation.lastMessageAt}
              className="text-muted-foreground tabular shrink-0 text-xs"
            >
              {formatDateTime(conversation.lastMessageAt)}
            </time>
          </div>
          <p className="text-muted-foreground truncate text-[13px]">
            {conversation.assignedTo ? conversation.assignedTo.name : 'Unassigned'}
            {' · '}
            {conversation.window.open ? 'Reply window open' : 'Reply window closed'}
          </p>
          {unread || conversation.documentReceived ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {unread ? <Badge tone="primary">{unreadText(conversation.unreadCount)}</Badge> : null}
              {conversation.documentReceived ? (
                <Badge tone="warning">
                  <FileText aria-hidden="true" className="size-3" />
                  Document received
                </Badge>
              ) : null}
            </div>
          ) : null}
        </div>
      </Link>
    </li>
  );
}

function EmptyList({ filters }: { filters: ConversationFilters }) {
  if (filters.status === 'closed') {
    return (
      <NoRecordsState
        title="No closed conversations"
        description="Conversations you close appear here. A closed conversation opens again when the contact writes."
      />
    );
  }
  if (filters.view === 'mine') {
    return (
      <AllDoneState
        title="Nothing assigned to you"
        description="Conversations a manager gives you, or that you take, appear here."
      />
    );
  }
  if (filters.view === 'unassigned') {
    return (
      <AllDoneState
        title="Every open conversation has someone"
        description="New WhatsApp enquiries that nobody has taken yet appear here."
      />
    );
  }
  return (
    <NoRecordsState
      title="No conversations yet"
      description="When someone writes to your connected WhatsApp number, the conversation appears here. The owner connects numbers in WhatsApp settings."
    />
  );
}

/**
 * The conversations in one view, latest message first, a page at a time.
 * Rows use `content-visibility`, as every long list here does (record-list.tsx).
 */
export function ConversationList({ filters }: { filters: ConversationFilters }) {
  const list = useInfiniteQuery(conversationListQueryOptions(filters));
  if (list.isPending) return <ConversationListSkeleton />;
  if (list.isError) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  const conversations = list.data.pages.flatMap((page) => page.items);
  if (conversations.length === 0) return <EmptyList filters={filters} />;
  return (
    <>
      <RecordList label="Conversations">
        {conversations.map((conversation) => (
          <ConversationRow key={conversation.id} conversation={conversation} filters={filters} />
        ))}
      </RecordList>
      <ShowMore {...list} failedText="Could not load more conversations. Try again." />
    </>
  );
}

/** On a phone, list and conversation are separate views: this is the way back to the list. */
export function BackToConversations({ filters }: { filters: ConversationFilters }) {
  return (
    <Button asChild variant="quiet" size="sm" className="lg:hidden">
      <Link to="/inbox" search={filters}>
        All conversations
      </Link>
    </Button>
  );
}
