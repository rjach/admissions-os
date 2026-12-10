import { type DeliveryState, type InboxMessage } from '@aos/shared';
import { Badge, Button, FormMessage } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Check, CheckCheck, CircleAlert, Clock, FileText, Mic } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { RecordList, RecordRow } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { formatDateTime } from '@/lib/format';
import { conversationMessagesQueryOptions } from '@/lib/inbox-api';
import { DELIVERY_STATE_LABELS, formatFileSize, SEND_FAILURE_TEXT } from '@/lib/inbox-labels';
import { HeldMessageActions } from './held-messages';
import { ThreadListSkeleton } from './inbox-skeletons';

const DELIVERY_ICONS: Record<DeliveryState, ReactNode> = {
  queued: <Clock aria-hidden="true" className="size-3.5" />,
  sent: <Check aria-hidden="true" className="size-3.5" />,
  delivered: <CheckCheck aria-hidden="true" className="size-3.5" />,
  read: <CheckCheck aria-hidden="true" className="text-primary-ink size-3.5" />,
  failed: <CircleAlert aria-hidden="true" className="text-destructive size-3.5" />,
  held: <CircleAlert aria-hidden="true" className="size-3.5" />,
  cancelled: <CircleAlert aria-hidden="true" className="size-3.5" />,
};

/** The state in words, with an icon that only repeats it. */
function DeliveryLine({ state }: { state: DeliveryState }) {
  return (
    <span className="flex items-center gap-1">
      {DELIVERY_ICONS[state]}
      {DELIVERY_STATE_LABELS[state]}
    </span>
  );
}

function senderOf(message: InboxMessage): string {
  if (message.direction === 'inbound') return 'The contact';
  return message.sentBy?.name ?? 'Your team';
}

function mediaSize(message: InboxMessage): string | null {
  const size = message.media?.sizeBytes;
  return size === null || size === undefined ? null : formatFileSize(size);
}

/** A note in the thread for something the inbox does not show itself. */
function ThreadNotice({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="bg-warning/10 flex items-start gap-2 rounded-md px-3 py-2.5 text-[13px] leading-snug">
      {icon}
      <div className="grid gap-0.5">{children}</div>
    </div>
  );
}

/**
 * A file sent in chat. It is never downloaded or shown: documents come in
 * through the portal's upload check (docs/08, W11).
 */
function MediaNotice({ message }: { message: InboxMessage }) {
  const size = mediaSize(message);
  return (
    <ThreadNotice
      icon={<FileText aria-hidden="true" className="text-warning mt-px size-4 shrink-0" />}
    >
      <p>A document arrived in chat. Ask them to upload it through the student portal.</p>
      {size ? <p className="text-muted-foreground tabular text-xs">{size}</p> : null}
    </ThreadNotice>
  );
}

function MessageBody({ message }: { message: InboxMessage }) {
  if (message.type === 'document' || message.type === 'image') {
    return <MediaNotice message={message} />;
  }
  if (message.type === 'audio') {
    return (
      <ThreadNotice
        icon={<Mic aria-hidden="true" className="text-warning mt-px size-4 shrink-0" />}
      >
        <p>A voice message arrived. Listen to it on the office WhatsApp phone.</p>
      </ThreadNotice>
    );
  }
  if (message.text === null) {
    return (
      <p className="text-muted-foreground text-sm">
        This message type cannot be shown here. Open the chat on the office WhatsApp phone.
      </p>
    );
  }
  // Text, never HTML: a message's words are data (frontend.md, "Security").
  return <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">{message.text}</p>;
}

function MessageRow({
  message,
  conversationId,
  canReply,
}: {
  message: InboxMessage;
  conversationId: string;
  canReply: boolean;
}) {
  const outbound = message.direction === 'outbound';
  const held = outbound && message.deliveryState === 'held';
  return (
    <RecordRow className="items-start">
      <div className="grid min-w-0 flex-1 gap-1.5">
        <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
          <Badge tone={outbound ? 'neutral' : 'primary'}>{outbound ? 'Sent' : 'Received'}</Badge>
          <span className="text-foreground font-medium">{senderOf(message)}</span>
          <time dateTime={message.sentAt} className="tabular">
            {formatDateTime(message.sentAt)}
          </time>
          {message.deliveryState ? <DeliveryLine state={message.deliveryState} /> : null}
        </p>
        {message.template ? (
          <p className="text-muted-foreground text-xs">{`Template: ${message.template.name}`}</p>
        ) : null}
        <MessageBody message={message} />
        {message.failure ? (
          <p className="text-destructive flex items-start gap-1.5 text-[13px]">
            <CircleAlert aria-hidden="true" className="mt-px size-4 shrink-0" />
            {SEND_FAILURE_TEXT[message.failure.code]}
          </p>
        ) : null}
        {held && canReply ? (
          <HeldMessageActions messageId={message.id} conversationId={conversationId} />
        ) : null}
      </div>
    </RecordRow>
  );
}

type MessagePages = ReturnType<typeof useMessagePages>;

function useMessagePages(conversationId: string) {
  return useInfiniteQuery(conversationMessagesQueryOptions(conversationId));
}

/** Loads the page before the oldest shown. It sits above the thread, where older messages go. */
function ShowEarlier({ thread }: { thread: MessagePages }) {
  if (!thread.hasNextPage && !thread.isFetchNextPageError) return null;
  return (
    <div className="grid gap-2">
      {thread.hasNextPage ? (
        <Button
          variant="secondary"
          size="sm"
          className="w-full"
          onClick={() => void thread.fetchNextPage()}
          pending={thread.isFetchingNextPage}
        >
          {thread.isFetchingNextPage ? 'Loading earlier messages' : 'Show earlier messages'}
        </Button>
      ) : null}
      {thread.isFetchNextPageError ? (
        <FormMessage>Could not load earlier messages. Try again.</FormMessage>
      ) : null}
    </div>
  );
}

/** The loaded messages, oldest at the top. Tells the thread once, when first shown. */
function ThreadMessages({
  messages,
  thread,
  conversationId,
  canReply,
  onShown,
}: {
  messages: readonly InboxMessage[];
  thread: MessagePages;
  conversationId: string;
  canReply: boolean;
  onShown: () => void;
}) {
  useEffect(() => onShown(), [onShown]);
  return (
    <div className="grid gap-4">
      <ShowEarlier thread={thread} />
      <RecordList label="Messages">
        {messages.map((message) => (
          <MessageRow
            key={message.id}
            message={message}
            conversationId={conversationId}
            canReply={canReply}
          />
        ))}
      </RecordList>
    </div>
  );
}

/**
 * The conversation's messages, read top to bottom: oldest first, the latest
 * last, just above the reply box. The API pages newest first, so each page
 * is reversed and older pages go on top.
 *
 * @param canReply - Whether the person may send or cancel a held message
 * @param onShown - Called when the messages are first on screen, to scroll to the latest
 */
export function MessageList({
  conversationId,
  canReply,
  onShown,
}: {
  conversationId: string;
  canReply: boolean;
  onShown: () => void;
}) {
  const thread = useMessagePages(conversationId);
  if (thread.isPending) return <ThreadListSkeleton label="Loading messages" />;
  if (thread.isError) {
    return <ErrorState error={thread.error} onRetry={() => void thread.refetch()} />;
  }
  const messages = thread.data.pages.flatMap((page) => page.items).reverse();
  if (messages.length === 0) {
    return (
      <NoRecordsState
        title="No messages yet"
        description="Messages with this contact appear here, the latest at the bottom."
      />
    );
  }
  return (
    <ThreadMessages
      messages={messages}
      thread={thread}
      conversationId={conversationId}
      canReply={canReply}
      onShown={onShown}
    />
  );
}
