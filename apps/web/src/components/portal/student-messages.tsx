import { PORTAL_TEXT_MAX_LENGTH, PortalTextSchema, type StaffPortalMessage } from '@aos/shared';
import {
  Badge,
  Button,
  Field,
  FormMessage,
  ListLoading,
  Section,
  Textarea,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { MessageSquare } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { formatDateTime } from '@/lib/format';
import { portalKeys, studentMessagesQueryOptions } from '@/lib/portal-api';
import { replyToStudent } from '@/lib/portal-actions';
import { failureSentence } from '@/lib/restricted-errors';

/** The reply box. Its own component, so typing does not re-render the thread. */
function ReplyForm({ studentId }: { studentId: string }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [error, setError] = useLiveErrors<string | undefined>(undefined, errorNow, [text]);
  const send = useMutation({
    mutationFn: () => replyToStudent(studentId, text.trim()),
    onSuccess: async () => {
      toast.success('Message sent to the portal');
      setText('');
      await queryClient.invalidateQueries({ queryKey: portalKeys.messages(studentId) });
    },
  });

  /** The check on what is on screen now. */
  function errorNow(): string | undefined {
    if (!PortalTextSchema.safeParse(text).success)
      return text.trim()
        ? `Keep the message under ${String(PORTAL_TEXT_MAX_LENGTH)} characters.`
        : 'Write the message first.';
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
    <form
      noValidate
      onSubmit={handleSubmit}
      className="bg-card shadow-raised grid gap-3 rounded-lg p-4"
    >
      <Field
        label="Message to the student"
        hint="The student reads it in the portal next time they sign in. No email or text message is sent."
        error={error}
      >
        <Textarea
          placeholder="Write your message"
          value={text}
          maxLength={PORTAL_TEXT_MAX_LENGTH}
          onChange={(event) => setText(event.target.value)}
        />
      </Field>
      {send.isError ? (
        <FormMessage>
          {failureSentence(send.error, 'Could not send the message. Try again.')}
        </FormMessage>
      ) : null}
      <div className="flex items-center justify-between gap-3">
        <p className="text-faint-foreground text-xs">Messages cannot be edited once sent.</p>
        <Button type="submit" size="sm" pending={send.isPending}>
          {send.isPending ? 'Sending' : 'Send'}
        </Button>
      </div>
    </form>
  );
}

function MessageLine({ message }: { message: StaffPortalMessage }) {
  const fromStudent = message.direction === 'from_student';
  return (
    <div className="grid min-w-0 flex-1 gap-1">
      <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
        <Badge tone={fromStudent ? 'primary' : 'neutral'}>
          {fromStudent ? 'From the student' : 'To the student'}
        </Badge>
        {fromStudent ? null : (
          <span className="text-foreground font-medium">
            {message.author?.name ?? 'A former colleague'}
          </span>
        )}
        <time dateTime={message.createdAt} className="tabular">
          {formatDateTime(message.createdAt)}
        </time>
        {fromStudent ? null : (
          <span>{message.readAt ? 'Read by the student' : 'Not read yet'}</span>
        )}
      </p>
      <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">{message.body}</p>
    </div>
  );
}

/**
 * Messages with the student through the portal, newest first, with a reply
 * box. Message text is shown as written, never as markup.
 */
export function StudentMessages({ studentId }: { studentId: string }) {
  const thread = useInfiniteQuery(studentMessagesQueryOptions(studentId));
  const messages = thread.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <div className="grid gap-8">
      <ReplyForm studentId={studentId} />
      <Section
        title="Portal messages"
        description="Newest first. Messages the student sends from the portal’s help page, and replies from your team. WhatsApp conversations are in the Inbox."
        card={false}
      >
        {thread.isPending ? (
          <ListLoading rows={4} label="Loading messages" />
        ) : thread.isError ? (
          <ErrorState error={thread.error} onRetry={() => void thread.refetch()} />
        ) : messages.length === 0 ? (
          <NoRecordsState
            title="No messages yet"
            description="When the student writes from the portal, their message appears here. You can write to them first."
          />
        ) : (
          <>
            <RecordList label="Portal messages">
              {messages.map((message) => (
                <RecordRow key={message.id} className="items-start">
                  <MessageSquare
                    aria-hidden="true"
                    className="text-faint-foreground mt-0.5 size-4 shrink-0"
                  />
                  <MessageLine message={message} />
                </RecordRow>
              ))}
            </RecordList>
            <ShowMore {...thread} failedText="Could not load more messages. Try again." />
          </>
        )}
      </Section>
    </div>
  );
}
