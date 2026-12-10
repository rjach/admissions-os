import {
  can,
  DOCUMENT_HANDLED_REASONS,
  type Conversation,
  type DocumentHandledBody,
  type Role,
} from '@aos/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  FormMessage,
  SegmentedControl,
  Select,
  toast,
} from '@aos/ui';
import { useMutation, useSuspenseQuery } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import {
  Archive,
  ArchiveRestore,
  BellOff,
  BellRing,
  CircleCheck,
  FileText,
  Link2,
  MoreHorizontal,
  Unlink,
  UserCog,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatDate, formatDateTime } from '@/lib/format';
import {
  closeConversation,
  linkConversation,
  markConversationRead,
  markDocumentHandled,
  recordOptOut,
  reopenConversation,
} from '@/lib/inbox-actions';
import { conversationQueryOptions, type ConversationFilters } from '@/lib/inbox-api';
import { DOCUMENT_HANDLED_REASON_LABELS, OPT_IN_SOURCE_LABELS } from '@/lib/inbox-labels';
import { BackToConversations, contactNameOf } from './conversation-list';
import {
  AssignConversationDialog,
  LinkConversationDialog,
  RecordOptInDialog,
} from './conversation-dialogs';
import { ConversationNotes } from './conversation-notes';
import { MessageList } from './message-list';
import { ReplyArea } from './reply-area';
import { useConversationRefresh } from './use-conversation-refresh';
import { failureSentence, restrictionOf } from '@/lib/restricted-errors';

type OpenDialog = 'assign' | 'link' | 'unlink' | 'opt-in' | 'opt-out' | 'document-handled' | null;
type ThreadTab = 'messages' | 'notes';

const TAB_OPTIONS = [
  { value: 'messages', label: 'Messages' },
  { value: 'notes', label: 'Notes' },
] as const;

/**
 * Marks the contact's messages read once the conversation is open, not on
 * hover: the route loader also runs when a person only points at a row.
 */
function useMarkRead(conversation: Conversation) {
  const refresh = useConversationRefresh(conversation.id);
  const markedFor = useRef<string | null>(null);
  const { mutate: mark } = useMutation({
    mutationFn: () => markConversationRead(conversation.id),
    onSuccess: () => refresh(),
  });
  const marker = `${conversation.id}:${conversation.lastMessageAt}`;
  const unread = conversation.unreadCount > 0;
  useEffect(() => {
    if (!unread || markedFor.current === marker) return;
    markedFor.current = marker;
    mark();
  }, [unread, marker, mark]);
}

function LinkedRecord({ conversation }: { conversation: Conversation }) {
  const link = conversation.link;
  if (!link) return <span>Not linked to a student or enquiry</span>;
  return link.kind === 'student' ? (
    <span>
      {'Student: '}
      <Link
        to="/students/$studentId"
        params={{ studentId: link.id }}
        className="text-foreground font-medium underline-offset-4 hover:underline"
      >
        {link.name}
      </Link>
    </span>
  ) : (
    <span>
      {'Enquiry: '}
      <Link
        to="/leads/$leadId"
        params={{ leadId: link.id }}
        className="text-foreground font-medium underline-offset-4 hover:underline"
      >
        {link.name}
      </Link>
    </span>
  );
}

/**
 * The opt-in, when there is one. Its absence only matters once the window
 * has closed: then a template needs it.
 */
function OptInLine({ conversation }: { conversation: Conversation }) {
  if (conversation.optIn) {
    return (
      <span>{`Opt-in: ${OPT_IN_SOURCE_LABELS[conversation.optIn.source]}, ${formatDate(conversation.optIn.agreedAt)}`}</span>
    );
  }
  return conversation.window.open ? null : <span>No opt-in recorded</span>;
}

function optInEventText(event: Conversation['optInHistory'][number]): string {
  if (event.kind === 'opt_out') return 'Opted out';
  const how = event.source ? OPT_IN_SOURCE_LABELS[event.source] : OPT_IN_SOURCE_LABELS.other;
  return event.agreedAt
    ? `Opted in: ${how}, agreed on ${formatDate(event.agreedAt)}`
    : `Opted in: ${how}`;
}

/** Every opt-in and opt-out staff recorded, newest first: who, how and when. Never changed. */
function OptInHistory({ conversation }: { conversation: Conversation }) {
  const history = conversation.optInHistory;
  if (history.length === 0) return null;
  return (
    <details className="group text-[13px]">
      <summary className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/40 w-fit cursor-pointer rounded-sm outline-none focus-visible:ring-[3px]">
        {`Opt-in history (${String(history.length)})`}
      </summary>
      <ul aria-label="Opt-in history" className="mt-2 grid gap-2 border-l pl-3">
        {history.map((event) => (
          <li key={`${event.kind}-${event.recordedAt}`} className="grid gap-0.5">
            <span className="font-medium">{optInEventText(event)}</span>
            <span className="text-muted-foreground tabular">
              {`Recorded by ${event.recordedBy?.name ?? 'a former colleague'}, ${formatDateTime(event.recordedAt)}`}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function ManageMenu({
  conversation,
  role,
  onOpen,
  onToggleStatus,
}: {
  conversation: Conversation;
  role: Role;
  onOpen: (dialog: Exclude<OpenDialog, null>) => void;
  onToggleStatus: () => void;
}) {
  const canUpdate = can(role, 'inbox.update');
  // A counsellor may only take a conversation nobody holds; hide what the API would refuse.
  const canAssign =
    can(role, 'inbox.assign') &&
    (role === 'owner' || role === 'branch_manager' || conversation.assignedTo === null);
  if (!canUpdate && !canAssign) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" size="icon-sm" aria-label="Manage this conversation">
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {canAssign ? (
          <DropdownMenuItem onSelect={() => onOpen('assign')}>
            <UserCog aria-hidden="true" />
            Assign
          </DropdownMenuItem>
        ) : null}
        {canUpdate ? (
          <>
            <DropdownMenuItem onSelect={() => onOpen('link')}>
              <Link2 aria-hidden="true" />
              {conversation.link ? 'Change link' : 'Link to a student or enquiry'}
            </DropdownMenuItem>
            {conversation.link ? (
              <DropdownMenuItem onSelect={() => onOpen('unlink')}>
                <Unlink aria-hidden="true" />
                Remove link
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            {conversation.optIn ? (
              <DropdownMenuItem onSelect={() => onOpen('opt-out')}>
                <BellOff aria-hidden="true" />
                Record opt-out
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={() => onOpen('opt-in')}>
                <BellRing aria-hidden="true" />
                Record opt-in
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={onToggleStatus}>
              {conversation.status === 'open' ? (
                <Archive aria-hidden="true" />
              ) : (
                <ArchiveRestore aria-hidden="true" />
              )}
              {conversation.status === 'open' ? 'Close conversation' : 'Reopen conversation'}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ThreadHeader({
  conversation,
  role,
  filters,
  onOpen,
}: {
  conversation: Conversation;
  role: Role;
  filters: ConversationFilters;
  onOpen: (dialog: Exclude<OpenDialog, null>) => void;
}) {
  const refresh = useConversationRefresh(conversation.id);
  const toggle = useMutation({
    mutationFn: () =>
      conversation.status === 'open'
        ? closeConversation(conversation.id)
        : reopenConversation(conversation.id),
    onSuccess: async () => {
      toast.success(
        conversation.status === 'open' ? 'Conversation closed' : 'Conversation reopened',
      );
      await refresh();
    },
    onError: (error) => {
      // A suspension or a support session already has its own toast.
      if (!restrictionOf(error)) toast.error('Could not change the conversation. Try again.');
    },
  });
  const name = contactNameOf(conversation);
  return (
    <div className="grid gap-3">
      <BackToConversations filters={filters} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-lg font-semibold tracking-[-0.01em]">{name}</h2>
          <div className="text-muted-foreground mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
            {conversation.status === 'closed' ? <Badge>Closed</Badge> : null}
            {name === conversation.contactPhone ? null : (
              <span className="tabular">{conversation.contactPhone}</span>
            )}
            <LinkedRecord conversation={conversation} />
            <span>
              {conversation.assignedTo
                ? `Assigned to ${conversation.assignedTo.name}`
                : 'Unassigned'}
            </span>
            <span>{`On ${conversation.channel.displayNumber}`}</span>
            <OptInLine conversation={conversation} />
          </div>
        </div>
        <ManageMenu
          conversation={conversation}
          role={role}
          onOpen={onOpen}
          onToggleStatus={() => toggle.mutate()}
        />
      </div>
      <OptInHistory conversation={conversation} />
    </div>
  );
}

/** Asks before removing the link: the upload link and suggestions stop with it. */
function UnlinkDialog({
  conversation,
  onClose,
}: {
  conversation: Conversation;
  onClose: () => void;
}) {
  const refresh = useConversationRefresh(conversation.id);
  const unlink = useMutation({
    mutationFn: () => linkConversation(conversation.id, { kind: 'none' }),
    onSuccess: async () => {
      toast.success('Link removed');
      await refresh();
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Remove the link"
      description={`The conversation will no longer be linked to ${conversation.link?.name ?? 'this record'}. The upload link and AI suggestions need a linked student.`}
      confirmLabel="Remove link"
      pendingLabel="Removing"
      pending={unlink.isPending}
      onConfirm={() => unlink.mutate()}
    >
      {unlink.isError ? (
        <FormMessage>
          {failureSentence(unlink.error, 'Could not remove the link. Try again.')}
        </FormMessage>
      ) : null}
    </ConfirmDialog>
  );
}

function OptOutDialog({
  conversation,
  onClose,
}: {
  conversation: Conversation;
  onClose: () => void;
}) {
  const refresh = useConversationRefresh(conversation.id);
  const optOut = useMutation({
    mutationFn: () => recordOptOut(conversation.id),
    onSuccess: async () => {
      toast.success('Opt-out recorded');
      await refresh();
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Record opt-out"
      description="Record that the contact no longer wants template messages. Outside the 24-hour window, nothing can then be sent to them."
      confirmLabel="Record opt-out"
      pendingLabel="Recording"
      tone="destructive"
      pending={optOut.isPending}
      onConfirm={() => optOut.mutate()}
    >
      {optOut.isError ? (
        <FormMessage>
          {failureSentence(optOut.error, 'Could not record the opt-out. Try again.')}
        </FormMessage>
      ) : null}
    </ConfirmDialog>
  );
}

const HANDLED_REASON_OPTIONS = DOCUMENT_HANDLED_REASONS.map((reason) => ({
  value: reason,
  label: DOCUMENT_HANDLED_REASON_LABELS[reason],
}));

type HandledReason = NonNullable<DocumentHandledBody['reason']>;

/** Clears the "a document arrived" banner without sending the upload link. Audited. */
function DocumentHandledDialog({
  conversation,
  onClose,
}: {
  conversation: Conversation;
  onClose: () => void;
}) {
  const refresh = useConversationRefresh(conversation.id);
  const [reason, setReason] = useState<HandledReason | ''>('');
  const handled = useMutation({
    mutationFn: () => markDocumentHandled(conversation.id, reason === '' ? {} : { reason }),
    onSuccess: async () => {
      toast.success('Marked as handled');
      await refresh();
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Mark the document as handled"
      description="The notice that a document arrived in chat is cleared. Your name and the time are recorded. Nothing is sent to the contact."
      confirmLabel="Mark as handled"
      pendingLabel="Saving"
      pending={handled.isPending}
      onConfirm={() => handled.mutate()}
    >
      <Field label="Reason" hint="Optional.">
        <Select
          value={reason}
          onChange={setReason}
          options={HANDLED_REASON_OPTIONS}
          placeholder="No reason given"
        />
      </Field>
      {handled.isError ? (
        <FormMessage>
          {failureSentence(handled.error, 'Could not mark the document as handled. Try again.')}
        </FormMessage>
      ) : null}
    </ConfirmDialog>
  );
}

/** A document arrived in chat: prompt the upload link, or let a person say it is dealt with. */
function DocumentBanner({ canAct, onMarkHandled }: { canAct: boolean; onMarkHandled: () => void }) {
  return (
    <div className="bg-warning/10 flex flex-wrap items-start justify-between gap-x-4 gap-y-2 rounded-md px-3 py-2.5 text-[13px] leading-snug">
      <p className="flex min-w-0 flex-1 basis-64 items-start gap-2">
        <FileText aria-hidden="true" className="text-warning mt-px size-4 shrink-0" />
        <span>
          A document arrived in chat. Ask them to upload it through the student portal, so it goes
          through the upload check. Files sent in chat are not saved.
        </span>
      </p>
      {canAct ? (
        <Button size="sm" variant="secondary" onClick={onMarkHandled}>
          <CircleCheck aria-hidden="true" />
          Mark as handled
        </Button>
      ) : null}
    </div>
  );
}

function Dialogs({
  open,
  conversation,
  role,
  onClose,
}: {
  open: OpenDialog;
  conversation: Conversation;
  role: Role;
  onClose: () => void;
}) {
  switch (open) {
    case 'assign':
      return <AssignConversationDialog conversation={conversation} role={role} onClose={onClose} />;
    case 'link':
      return <LinkConversationDialog conversation={conversation} onClose={onClose} />;
    case 'unlink':
      return <UnlinkDialog conversation={conversation} onClose={onClose} />;
    case 'opt-in':
      return <RecordOptInDialog conversation={conversation} onClose={onClose} />;
    case 'opt-out':
      return <OptOutDialog conversation={conversation} onClose={onClose} />;
    case 'document-handled':
      return <DocumentHandledDialog conversation={conversation} onClose={onClose} />;
    case null:
      return null;
  }
}

/**
 * One WhatsApp conversation: who it is with, then the messages read top to
 * bottom with the reply box under the latest, or the team's notes. Loaded by
 * the route before it renders. Controls show only what the person's role may
 * do; the API decides.
 */
export function ConversationThread({
  conversationId,
  role,
  filters,
}: {
  conversationId: string;
  role: Role;
  filters: ConversationFilters;
}) {
  const { data: conversation } = useSuspenseQuery(conversationQueryOptions(conversationId));
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const [tab, setTab] = useState<ThreadTab>('messages');
  const threadEnd = useRef<HTMLDivElement>(null);
  useMarkRead(conversation);
  // Opens at the latest message and the reply box, as a chat does. Once, so reading older
  // messages is not interrupted when new ones arrive.
  const scrolled = useRef(false);
  const scrollToLatest = useCallback(() => {
    if (scrolled.current) return;
    scrolled.current = true;
    threadEnd.current?.scrollIntoView({ block: 'end' });
  }, []);
  // The router restores the window's scroll once a navigation has rendered, which is
  // after the messages appear when they were loaded on hover. Scroll again then, once.
  const router = useRouter();
  useEffect(() => {
    const stopListening = router.subscribe('onRendered', () => {
      stopListening();
      if (scrolled.current) threadEnd.current?.scrollIntoView({ block: 'end' });
    });
    return stopListening;
  }, [router]);
  const canReply = can(role, 'inbox.reply');

  return (
    <div className="grid gap-6">
      <ThreadHeader conversation={conversation} role={role} filters={filters} onOpen={setDialog} />
      {conversation.documentReceived ? (
        <DocumentBanner canAct={canReply} onMarkHandled={() => setDialog('document-handled')} />
      ) : null}
      <div className="grid gap-4">
        <SegmentedControl
          aria-label="Show"
          size="sm"
          className="sm:w-64"
          value={tab}
          onChange={setTab}
          options={TAB_OPTIONS}
        />
        {tab === 'messages' ? (
          <>
            <MessageList
              conversationId={conversation.id}
              canReply={canReply}
              onShown={scrollToLatest}
            />
            {canReply ? (
              <ReplyArea
                conversation={conversation}
                role={role}
                onRecordOptIn={() => setDialog('opt-in')}
              />
            ) : null}
            <div ref={threadEnd} aria-hidden="true" />
          </>
        ) : (
          <ConversationNotes conversationId={conversation.id} canWrite={can(role, 'inbox.note')} />
        )}
      </div>
      <Dialogs
        open={dialog}
        conversation={conversation}
        role={role}
        onClose={() => setDialog(null)}
      />
    </div>
  );
}
