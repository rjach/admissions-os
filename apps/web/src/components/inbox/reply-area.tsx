import { can, MAX_WHATSAPP_TEXT_LENGTH, type Conversation, type Role } from '@aos/shared';
import { Button, ConfirmDialog, Field, FormMessage, Textarea, toast, useLiveErrors } from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Info, Link2, Send } from 'lucide-react';
import { useState, type ReactNode, type SubmitEvent } from 'react';
import { formatDateTime } from '@/lib/format';
import { sendConversationMessage, sendUploadLink } from '@/lib/inbox-actions';
import { sendFailureText, uploadLinkFailureText } from '@/lib/inbox-errors';
import { UPLOAD_LINK_BLOCK_TEXT } from '@/lib/inbox-labels';
import { InboxAssistance } from './inbox-assistance';
import { TemplateSendDialog } from './template-send-dialog';
import { useConversationRefresh } from './use-conversation-refresh';

function windowText(conversation: Conversation): string {
  const { open, closesAt } = conversation.window;
  if (open && closesAt) {
    return `You can write freely until ${formatDateTime(closesAt)}. After that, only approved templates can be sent.`;
  }
  if (closesAt) {
    return `The 24-hour reply window closed on ${formatDateTime(closesAt)}. It opens again when the contact writes.`;
  }
  return 'The contact has not written yet, so the 24-hour reply window is not open.';
}

function Notice({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="bg-muted grid gap-3 rounded-md px-3 py-2.5 text-[13px] leading-snug">
      <p className="flex items-start gap-2">
        <Info aria-hidden="true" className="text-muted-foreground mt-px size-4 shrink-0" />
        <span>{children}</span>
      </p>
      {action ? <div>{action}</div> : null}
    </div>
  );
}

/** What "Use this draft" put in the reply box, and which suggestion it came from. */
interface ReplyDraft {
  text: string;
  suggestionId: string | null;
  /** Bumped on each use, so the box is remounted with the new text. */
  version: number;
}

/**
 * Free text, while the window is open. Its own component holding its own
 * text, so typing re-renders only this box and not the thread. A message
 * started from an AI draft says so to the API even when edited, so the audit
 * shows where it came from.
 */
function TextComposer({ conversation, draft }: { conversation: Conversation; draft: ReplyDraft }) {
  const refresh = useConversationRefresh(conversation.id);
  const [text, setText] = useState(draft.text);
  const [fromSuggestionId, setFromSuggestionId] = useState(draft.suggestionId);
  const [error, setError] = useLiveErrors<string | undefined>(undefined, errorNow, [text]);
  const send = useMutation({
    mutationFn: () =>
      sendConversationMessage(conversation.id, {
        kind: 'text',
        text: text.trim(),
        ...(fromSuggestionId ? { fromSuggestionId } : {}),
      }),
    onSuccess: async () => {
      toast.success('Sending the message');
      setText('');
      setFromSuggestionId(null);
      await refresh();
    },
    onError: () => refresh(),
  });

  /** The check on what is on screen now. */
  function errorNow(): string | undefined {
    if (text.trim() === '') return 'Write the message first.';
    if (text.trim().length > MAX_WHATSAPP_TEXT_LENGTH)
      return 'WhatsApp takes up to 4,096 characters. Shorten the message.';
    return undefined;
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorNow();
    setError(next);
    if (next) return;
    send.mutate();
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="grid gap-3">
      <Field label="Reply" hint={windowText(conversation)} error={error}>
        <Textarea
          placeholder="Write your reply"
          value={text}
          maxLength={MAX_WHATSAPP_TEXT_LENGTH}
          onChange={(event) => setText(event.target.value)}
        />
      </Field>
      {send.isError ? <FormMessage>{sendFailureText(send.error)}</FormMessage> : null}
      <div className="flex justify-end">
        <Button type="submit" size="sm" pending={send.isPending}>
          {send.isPending ? null : <Send aria-hidden="true" />}
          {send.isPending ? 'Sending' : 'Send'}
        </Button>
      </div>
    </form>
  );
}

/** Why the upload link cannot be sent, with the way forward where there is one. */
function UploadLinkBlocked({ conversation }: { conversation: Conversation }) {
  const blockedBy = conversation.uploadLink.blockedBy ?? 'not_linked_to_student';
  const student = conversation.link?.kind === 'student' ? conversation.link : null;
  return (
    <div className="grid gap-1.5">
      <p className="text-muted-foreground flex items-start gap-2 text-[13px] leading-snug">
        <Link2 aria-hidden="true" className="mt-px size-4 shrink-0" />
        <span>{UPLOAD_LINK_BLOCK_TEXT[blockedBy]}</span>
      </p>
      {blockedBy === 'portal_account_missing' && student ? (
        <div className="pl-6">
          <Button asChild variant="link" size="sm">
            <Link to="/students/$studentId/portal" params={{ studentId: student.id }}>
              Open the Portal tab
            </Link>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Sends the student's portal sign-in link, so documents come in through the
 * upload check and not as chat attachments. Outbound, so it asks first.
 */
function UploadLinkButton({ conversation }: { conversation: Conversation }) {
  const refresh = useConversationRefresh(conversation.id);
  const [confirming, setConfirming] = useState(false);
  const send = useMutation({
    mutationFn: () => sendUploadLink(conversation.id),
    onSuccess: async () => {
      toast.success('Sending the upload link');
      setConfirming(false);
      await refresh();
    },
    onError: () => refresh(),
  });
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setConfirming(true)}>
        <Link2 aria-hidden="true" />
        Send upload link
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => {
          setConfirming(open);
          if (!open) send.reset();
        }}
        title="Send the upload link"
        description="The student’s portal sign-in link is sent to this WhatsApp chat. Documents they upload there go through the upload check."
        confirmLabel="Send link"
        pendingLabel="Sending"
        pending={send.isPending}
        onConfirm={() => send.mutate()}
      >
        {send.isError ? <FormMessage>{uploadLinkFailureText(send.error)}</FormMessage> : null}
      </ConfirmDialog>
    </>
  );
}

/** What can be sent now, by the window, the opt-in and the number. */
function ComposerFor({
  conversation,
  role,
  draft,
  onChooseTemplate,
  onRecordOptIn,
}: {
  conversation: Conversation;
  role: Role;
  draft: ReplyDraft;
  onChooseTemplate: () => void;
  onRecordOptIn: () => void;
}) {
  if (conversation.channel.status === 'disconnected') {
    return (
      <Notice>
        {`Your WhatsApp number ${conversation.channel.displayNumber} is disconnected, so nothing can be sent from this conversation. The owner can connect it again in WhatsApp settings.`}
      </Notice>
    );
  }
  const templateButton = conversation.templatesAllowed ? (
    <Button size="sm" variant="secondary" onClick={onChooseTemplate}>
      Send a template
    </Button>
  ) : null;
  if (conversation.textAllowed) {
    return (
      <div className="grid gap-3">
        <TextComposer key={draft.version} conversation={conversation} draft={draft} />
        {templateButton ? <div>{templateButton}</div> : null}
      </div>
    );
  }
  if (conversation.templatesAllowed) {
    return (
      <Notice action={templateButton}>
        {`${windowText(conversation)} The contact opted in, so you can send an approved template.`}
      </Notice>
    );
  }
  return (
    <Notice
      action={
        can(role, 'inbox.update') ? (
          <Button size="sm" variant="secondary" onClick={onRecordOptIn}>
            Record opt-in
          </Button>
        ) : null
      }
    >
      {`${windowText(conversation)} Outside the window, WhatsApp allows only approved templates, and only to a contact who agreed to receive them. Record the opt-in if the contact agreed.`}
    </Notice>
  );
}

/**
 * The reply box, the upload link and AI suggestions. The draft from a
 * suggestion lives here and reaches the text box only when a person presses
 * "Use this draft"; the box is then remounted with it.
 */
export function ReplyArea({
  conversation,
  role,
  onRecordOptIn,
}: {
  conversation: Conversation;
  role: Role;
  onRecordOptIn: () => void;
}) {
  const [draft, setDraft] = useState<ReplyDraft>({ text: '', suggestionId: null, version: 0 });
  const [choosingTemplate, setChoosingTemplate] = useState(false);
  const canSuggest = can(role, 'inbox.suggest');

  return (
    <section
      aria-label="Send to the contact"
      className="bg-card shadow-raised grid gap-4 rounded-lg p-4"
    >
      <ComposerFor
        conversation={conversation}
        role={role}
        draft={draft}
        onChooseTemplate={() => setChoosingTemplate(true)}
        onRecordOptIn={onRecordOptIn}
      />
      <div className="grid gap-4 border-t pt-4">
        {conversation.uploadLink.available ? (
          <div>
            <UploadLinkButton conversation={conversation} />
          </div>
        ) : (
          <UploadLinkBlocked conversation={conversation} />
        )}
        {canSuggest ? (
          <InboxAssistance
            conversation={conversation}
            onUseDraft={(text, suggestionId) =>
              setDraft((current) => ({ text, suggestionId, version: current.version + 1 }))
            }
          />
        ) : null}
      </div>
      {choosingTemplate ? (
        <TemplateSendDialog
          conversation={conversation}
          onClose={() => setChoosingTemplate(false)}
        />
      ) : null}
    </section>
  );
}
