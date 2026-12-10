import { SearchTextSchema, type ConversationContact, type ConversationListItem } from '@aos/shared';
import { Badge, Button, cn, SegmentedControl } from '@aos/ui';
import {
  useInfiniteQuery,
  type InfiniteData,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { FileText, Image, MessageCircleQuestion, Mic } from 'lucide-react';
import { useCallback, useState, type ReactNode } from 'react';
import { RecordList, ShowMore } from '@/components/record-list';
import { SearchBox } from '@/components/search-box';
import { AllDoneState, ErrorState, NoRecordsState, NoResultsState } from '@/components/states';
import { formatDateTime } from '@/lib/format';
import {
  conversationListQueryOptions,
  conversationSearchQueryOptions,
  type ConversationFilters,
} from '@/lib/inbox-api';
import { LAST_INBOUND_TEXT, replyWindowRowText } from '@/lib/inbox-labels';
import { ConversationListSkeleton } from './inbox-skeletons';

const VIEW_OPTIONS = [
  { value: 'mine', label: 'Mine' },
  { value: 'unassigned', label: 'Unassigned' },
  { value: 'needs_reply', label: 'Needs reply' },
  { value: 'all', label: 'All' },
] as const;

const STATUS_OPTIONS = [
  { value: 'open', label: 'Open' },
  { value: 'closed', label: 'Closed' },
] as const;

type ConversationPages = UseInfiniteQueryResult<
  InfiniteData<{ items: ConversationListItem[]; nextCursor: string | null }>
>;

/** Who the contact is, as best we know: the linked record's name, else their WhatsApp name, else the number. */
export function contactNameOf(conversation: ConversationContact): string {
  return conversation.link?.name ?? conversation.profileName ?? conversation.contactPhone;
}

function unreadText(count: number): string {
  return count === 1 ? '1 unread' : `${String(count)} unread`;
}

function lastInboundIcon(type: ConversationListItem['lastInboundType']): ReactNode {
  if (type === 'audio') return <Mic aria-hidden="true" className="size-3" />;
  if (type === 'image') return <Image aria-hidden="true" className="size-3" />;
  if (type === 'document') return <FileText aria-hidden="true" className="size-3" />;
  return <MessageCircleQuestion aria-hidden="true" className="size-3" />;
}

/**
 * A voice message, file or unsupported message as the contact's newest one,
 * in words. A document still waiting for the upload link already has its own
 * badge, so it is not said twice.
 */
function LastInbound({ conversation }: { conversation: ConversationListItem }) {
  const type = conversation.lastInboundType;
  const text = type ? LAST_INBOUND_TEXT[type] : undefined;
  if (!type || !text) return null;
  if (conversation.documentReceived && (type === 'document' || type === 'image')) return null;
  return (
    <Badge>
      {lastInboundIcon(type)}
      {text}
    </Badge>
  );
}

function RowBadges({ conversation }: { conversation: ConversationListItem }) {
  const unread = conversation.unreadCount > 0;
  const open = conversation.status === 'open';
  return (
    <div className="flex flex-wrap items-center gap-1.5 empty:hidden">
      {open ? null : <Badge>Closed</Badge>}
      {open && conversation.awaitingReply ? <Badge tone="primary">Needs reply</Badge> : null}
      {unread ? <Badge tone="primary">{unreadText(conversation.unreadCount)}</Badge> : null}
      {conversation.documentReceived ? (
        <Badge tone="warning">
          <FileText aria-hidden="true" className="size-3" />
          Document received
        </Badge>
      ) : null}
      <LastInbound conversation={conversation} />
    </div>
  );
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
            {replyWindowRowText(conversation, new Date())}
          </p>
          <RowBadges conversation={conversation} />
        </div>
      </Link>
    </li>
  );
}

function ConversationRows({
  query,
  filters,
}: {
  query: ConversationPages;
  filters: ConversationFilters;
}) {
  const conversations = query.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      <RecordList label="Conversations">
        {conversations.map((conversation) => (
          <ConversationRow key={conversation.id} conversation={conversation} filters={filters} />
        ))}
      </RecordList>
      <ShowMore {...query} failedText="Could not load more conversations. Try again." />
    </>
  );
}

function EmptyList({ filters }: { filters: ConversationFilters }) {
  if (filters.view === 'needs_reply') {
    return (
      <AllDoneState
        title="Nobody is waiting for a reply"
        description="Open conversations where the contact wrote last appear here, the longest wait first."
      />
    );
  }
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
 * The conversations in one view, a page at a time.
 * Rows use `content-visibility`, as every long list here does (record-list.tsx).
 */
function ConversationList({ filters }: { filters: ConversationFilters }) {
  const list = useInfiniteQuery(conversationListQueryOptions(filters));
  if (list.isPending) return <ConversationListSkeleton />;
  if (list.isError) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
  if (list.data.pages[0]?.items.length === 0) return <EmptyList filters={filters} />;
  return <ConversationRows query={list} filters={filters} />;
}

/** Conversations whose contact's WhatsApp name or number matches, open and closed. */
function SearchResults({ text, filters }: { text: string; filters: ConversationFilters }) {
  const results = useInfiniteQuery(conversationSearchQueryOptions(text));
  if (results.isPending) return <ConversationListSkeleton />;
  if (results.isError) {
    return <ErrorState error={results.error} onRetry={() => void results.refetch()} />;
  }
  if (results.data.pages[0]?.items.length === 0) {
    return (
      <NoResultsState
        title="No conversation matches"
        description="Search by the name the contact set in WhatsApp, or by part of their phone number."
      />
    );
  }
  return <ConversationRows query={results} filters={filters} />;
}

/**
 * The left pane of the inbox: search, the views, and the list. The search
 * text stays in memory and goes to the API in a request body, never the
 * address. The views and status are codes, so they live in the address.
 */
export function ConversationsPane({
  filters,
  onFiltersChange,
}: {
  filters: ConversationFilters;
  onFiltersChange: (next: Partial<ConversationFilters>) => void;
}) {
  const [text, setText] = useState('');
  const onSettle = useCallback((settled: string) => setText(settled), []);
  const searching = SearchTextSchema.safeParse(text).success;
  return (
    <>
      <div className="grid gap-2">
        <SearchBox
          label="Search conversations"
          placeholder="Search by name or phone"
          onSettle={onSettle}
        />
        {searching ? (
          <p className="text-muted-foreground text-[13px]">
            Searching every conversation you can see, open and closed.
          </p>
        ) : (
          <>
            <SegmentedControl
              aria-label="Conversations to show"
              size="sm"
              value={filters.view}
              onChange={(view) => onFiltersChange({ view })}
              options={VIEW_OPTIONS}
            />
            {/* Needs reply lists open conversations only, so open or closed does not apply. */}
            {filters.view === 'needs_reply' ? null : (
              <SegmentedControl
                aria-label="Open or closed"
                size="sm"
                value={filters.status}
                onChange={(status) => onFiltersChange({ status })}
                options={STATUS_OPTIONS}
              />
            )}
          </>
        )}
      </div>
      <div>
        {searching ? (
          <SearchResults text={text} filters={filters} />
        ) : (
          <ConversationList filters={filters} />
        )}
      </div>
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
