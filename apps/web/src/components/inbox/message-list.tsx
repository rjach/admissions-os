import { type DeliveryState, type InboxMessage } from '@aos/shared';
import { Badge } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Check, CheckCheck, CircleAlert, Clock, FileText } from 'lucide-react';
import type { ReactNode } from 'react';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { formatDateTime } from '@/lib/format';
import { conversationMessagesQueryOptions } from '@/lib/inbox-api';
import { DELIVERY_STATE_LABELS, formatFileSize, SEND_FAILURE_TEXT } from '@/lib/inbox-labels';
import { ConversationListSkeleton } from './inbox-skeletons';

const DELIVERY_ICONS: Record<DeliveryState, ReactNode> = {
  queued: <Clock aria-hidden="true" className="size-3.5" />,
  sent: <Check aria-hidden="true" className="size-3.5" />,
  delivered: <CheckCheck aria-hidden="true" className="size-3.5" />,
  read: <CheckCheck aria-hidden="true" className="text-primary-ink size-3.5" />,
  failed: <CircleAlert aria-hidden="true" className="text-destructive size-3.5" />,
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

/**
 * A file sent in chat. It is never downloaded or shown: documents come in
 * through the portal's upload check (docs/08, W11).
 */
function MediaNotice({ message }: { message: InboxMessage }) {
  const size = mediaSize(message);
  return (
    <div className="bg-warning/10 flex items-start gap-2 rounded-md px-3 py-2.5 text-[13px] leading-snug">
      <FileText aria-hidden="true" className="text-warning mt-px size-4 shrink-0" />
      <div className="grid gap-0.5">
        <p>
          {message.type === 'image'
            ? 'A photo arrived in chat. Ask the student to use the upload link.'
            : 'A document arrived in chat. Ask the student to use the upload link.'}
        </p>
        {size ? <p className="text-muted-foreground tabular text-xs">{size}</p> : null}
      </div>
    </div>
  );
}

function MessageBody({ message }: { message: InboxMessage }) {
  if (message.type === 'document' || message.type === 'image') {
    return <MediaNotice message={message} />;
  }
  if (message.text === null) {
    return (
      <p className="text-muted-foreground text-sm">
        A kind of message the inbox does not show, such as a sticker or a location. Check the phone
        if you need it.
      </p>
    );
  }
  // Text, never HTML: a message's words are data (frontend.md, "Security").
  return <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">{message.text}</p>;
}

function MessageRow({ message }: { message: InboxMessage }) {
  const outbound = message.direction === 'outbound';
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
      </div>
    </RecordRow>
  );
}

/** The conversation's messages, newest first, a page at a time. */
export function MessageList({ conversationId }: { conversationId: string }) {
  const thread = useInfiniteQuery(conversationMessagesQueryOptions(conversationId));
  if (thread.isPending) return <ConversationListSkeleton />;
  if (thread.isError) {
    return <ErrorState error={thread.error} onRetry={() => void thread.refetch()} />;
  }
  const messages = thread.data.pages.flatMap((page) => page.items);
  if (messages.length === 0) {
    return (
      <NoRecordsState
        title="No messages yet"
        description="Messages with this contact appear here, newest first."
      />
    );
  }
  return (
    <>
      <RecordList label="Messages">
        {messages.map((message) => (
          <MessageRow key={message.id} message={message} />
        ))}
      </RecordList>
      <ShowMore {...thread} failedText="Could not load earlier messages. Try again." />
    </>
  );
}
