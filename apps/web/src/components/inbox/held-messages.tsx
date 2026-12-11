import type { HeldMessage, InboxMessage } from '@aos/shared';
import { Button, ConfirmDialog, FormMessage, toast } from '@aos/ui';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { CircleAlert, Send, X } from 'lucide-react';
import { useState } from 'react';
import { contactNameOf } from '@/components/inbox/conversation-list';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { formatDateTime } from '@/lib/format';
import { cancelHeldMessage, sendHeldMessage } from '@/lib/inbox-actions';
import { heldMessagesQueryOptions, inboxKeys, type ConversationFilters } from '@/lib/inbox-api';
import { heldCancelFailureText, heldSendFailureText } from '@/lib/inbox-errors';

/*
  Sends queued before the organisation was suspended (founder, 10 December
  2026). After a restore they wait: nothing is sent until a named person
  presses Send, and Cancel is final. Both are audited by the API.
*/

export const HELD_EXPLANATION =
  'Queued before your account was suspended. Send or cancel each one.';

/** The message in a line: its words, or the template's name when it is a template. */
function previewOf(message: InboxMessage): string {
  if (message.text) return message.text;
  if (message.template) return `Template: ${message.template.name}`;
  return 'A message';
}

type HeldDecision = 'send' | 'cancel';

const DECISIONS = {
  send: {
    title: 'Send this held message?',
    description:
      'It goes to the contact now, under your name. The same rules apply as for a new message: the 24-hour window and the opt-in.',
    confirmLabel: 'Send message',
    pendingLabel: 'Sending',
    done: 'Message queued to send',
    act: sendHeldMessage,
    failure: heldSendFailureText,
  },
  cancel: {
    title: 'Cancel this held message?',
    description:
      'It will never be sent. This cannot be undone. Your name and the time are recorded.',
    confirmLabel: 'Cancel message',
    pendingLabel: 'Cancelling',
    done: 'Message cancelled',
    act: cancelHeldMessage,
    failure: heldCancelFailureText,
  },
} as const;

/** Asks before sending or cancelling one held message, and says why it was refused. */
function HeldDecisionDialog({
  decision,
  messageId,
  conversationId,
  onClose,
}: {
  decision: HeldDecision;
  messageId: string;
  conversationId: string;
  onClose: () => void;
}) {
  const copy = DECISIONS[decision];
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: () => copy.act(messageId),
    onSuccess: async () => {
      toast.success(copy.done);
      // The conversation's messages and the lists, which hold the held list too.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: inboxKeys.conversation(conversationId) }),
        queryClient.invalidateQueries({ queryKey: inboxKeys.lists() }),
      ]);
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      icon={decision === 'send' ? <Send /> : <X />}
      title={copy.title}
      description={copy.description}
      confirmLabel={copy.confirmLabel}
      pendingLabel={copy.pendingLabel}
      cancelLabel="Keep it held"
      tone={decision === 'cancel' ? 'destructive' : 'default'}
      pending={change.isPending}
      onConfirm={() => change.mutate()}
    >
      {change.isError ? <FormMessage>{copy.failure(change.error)}</FormMessage> : null}
    </ConfirmDialog>
  );
}

/** Send and Cancel under a held message in its conversation. Each is confirmed. */
export function HeldMessageActions({
  messageId,
  conversationId,
}: {
  messageId: string;
  conversationId: string;
}) {
  const [decision, setDecision] = useState<HeldDecision | null>(null);
  return (
    <div className="grid gap-2">
      <p className="text-muted-foreground text-[13px]">{HELD_EXPLANATION}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => setDecision('send')}>
          <Send aria-hidden="true" />
          Send
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setDecision('cancel')}>
          <X aria-hidden="true" />
          Cancel
        </Button>
      </div>
      {decision ? (
        <HeldDecisionDialog
          decision={decision}
          messageId={messageId}
          conversationId={conversationId}
          onClose={() => setDecision(null)}
        />
      ) : null}
    </div>
  );
}

function HeldRow({ held, filters }: { held: HeldMessage; filters: ConversationFilters }) {
  return (
    <RecordRow className="flex-wrap">
      <div className="grid min-w-0 flex-1 basis-48 gap-0.5">
        <p className="truncate text-sm font-medium">{contactNameOf(held)}</p>
        <p className="truncate text-sm">{previewOf(held.message)}</p>
        <time dateTime={held.message.sentAt} className="text-muted-foreground tabular text-xs">
          {formatDateTime(held.message.sentAt)}
        </time>
      </div>
      <Button asChild size="sm" variant="secondary">
        <Link
          to="/inbox/$conversationId"
          params={{ conversationId: held.conversationId }}
          search={filters}
        >
          Open conversation
        </Link>
      </Button>
    </RecordRow>
  );
}

/**
 * Above the conversation list, only while something is held: what is waiting
 * and where. Send and Cancel are in the conversation, beside its reply window.
 * Loaded by the inbox route, so it is there on first paint and nothing moves.
 */
export function HeldMessagesNotice({ filters }: { filters: ConversationFilters }) {
  const held = useInfiniteQuery(heldMessagesQueryOptions());
  if (held.isPending) return null;
  if (held.isError) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <FormMessage>Could not check for held messages.</FormMessage>
        <Button size="sm" variant="quiet" onClick={() => void held.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  const items = held.data.pages.flatMap((page) => page.items);
  if (items.length === 0) return null;
  return (
    <section aria-label="Held messages" className="grid gap-2">
      <div className="grid gap-0.5">
        <h2 className="flex items-center gap-1.5 text-sm font-medium">
          <CircleAlert aria-hidden="true" className="text-warning size-4" />
          {items.length === 1 ? '1 held message' : `${String(items.length)} held messages`}
        </h2>
        <p className="text-muted-foreground text-[13px]">{HELD_EXPLANATION}</p>
      </div>
      <RecordList label="Held messages">
        {items.map((item) => (
          <HeldRow key={item.message.id} held={item} filters={filters} />
        ))}
      </RecordList>
      <ShowMore {...held} failedText="Could not load more held messages. Try again." />
    </section>
  );
}
