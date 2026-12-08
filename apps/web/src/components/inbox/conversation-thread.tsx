import { can, type Conversation, type Role } from '@aos/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  FormMessage,
  SegmentedControl,
  toast,
} from '@aos/ui';
import { useMutation, useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import {
  Archive,
  ArchiveRestore,
  BellOff,
  BellRing,
  FileText,
  Link2,
  MoreHorizontal,
  Unlink,
  UserCog,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatDate } from '@/lib/format';
import {
  closeConversation,
  linkConversation,
  markConversationRead,
  recordOptOut,
  reopenConversation,
} from '@/lib/inbox-actions';
import { conversationQueryOptions, type ConversationFilters } from '@/lib/inbox-api';
import { OPT_IN_SOURCE_LABELS } from '@/lib/inbox-labels';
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

type OpenDialog = 'assign' | 'link' | 'unlink' | 'opt-in' | 'opt-out' | null;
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
    onError: () => toast.error('Could not change the conversation. Try again.'),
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
            <span>
              {conversation.optIn
                ? `Opt-in: ${OPT_IN_SOURCE_LABELS[conversation.optIn.source]}, ${formatDate(conversation.optIn.agreedAt)}`
                : 'No opt-in recorded'}
            </span>
          </div>
        </div>
        <ManageMenu
          conversation={conversation}
          role={role}
          onOpen={onOpen}
          onToggleStatus={() => toggle.mutate()}
        />
      </div>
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
      {unlink.isError ? <FormMessage>Could not remove the link. Try again.</FormMessage> : null}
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
      {optOut.isError ? <FormMessage>Could not record the opt-out. Try again.</FormMessage> : null}
    </ConfirmDialog>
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
    case null:
      return null;
  }
}

/**
 * One WhatsApp conversation: who it is with, the reply box, then the
 * messages or the team's notes. Loaded by the route before it renders.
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
  useMarkRead(conversation);

  return (
    <div className="grid gap-6">
      <ThreadHeader conversation={conversation} role={role} filters={filters} onOpen={setDialog} />
      {conversation.documentReceived ? (
        <p className="bg-warning/10 flex items-start gap-2 rounded-md px-3 py-2.5 text-[13px] leading-snug">
          <FileText aria-hidden="true" className="text-warning mt-px size-4 shrink-0" />
          <span>
            A document arrived in chat. Ask the student to use the upload link, so it goes through
            the upload check. Files sent in chat are not saved.
          </span>
        </p>
      ) : null}
      {can(role, 'inbox.reply') ? (
        <ReplyArea
          conversation={conversation}
          role={role}
          onRecordOptIn={() => setDialog('opt-in')}
        />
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
          <MessageList conversationId={conversation.id} />
        ) : (
          <ConversationNotes
            conversationId={conversation.id}
            canWrite={can(role, 'inbox.update')}
          />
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
