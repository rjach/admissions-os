import { NoteTextSchema } from '@aos/shared';
import { Button, Field, FormMessage, Textarea, toast, useLiveErrors } from '@aos/ui';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { StickyNote } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { formatDateTime } from '@/lib/format';
import { addConversationNote } from '@/lib/inbox-actions';
import { conversationNotesQueryOptions, inboxKeys } from '@/lib/inbox-api';
import { ThreadListLoading } from './inbox-loading';
import { failureSentence } from '@/lib/restricted-errors';

/** Its own component, so typing a note does not re-render the list. */
function AddConversationNote({ conversationId }: { conversationId: string }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [error, setError] = useLiveErrors<string | undefined>(undefined, errorNow, [text]);
  const add = useMutation({
    mutationFn: () => addConversationNote(conversationId, text.trim()),
    onSuccess: async () => {
      toast.success('Note added');
      setText('');
      await queryClient.invalidateQueries({ queryKey: inboxKeys.notes(conversationId) });
    },
  });

  /** The check on what is on screen now. */
  function errorNow(): string | undefined {
    if (!NoteTextSchema.safeParse(text).success) return 'Write the note first.';
    return undefined;
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorNow();
    setError(next);
    if (next) return;
    add.mutate();
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="bg-card shadow-raised grid gap-3 rounded-lg p-4"
    >
      <Field
        label="Internal note"
        hint="For your colleagues. The contact never sees it."
        error={error}
      >
        <Textarea
          placeholder="Write a note for colleagues"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </Field>
      {add.isError ? (
        <FormMessage>
          {failureSentence(add.error, 'Could not save the note. Try again.')}
        </FormMessage>
      ) : null}
      <div className="flex items-center justify-between gap-3">
        <p className="text-faint-foreground text-xs">Notes cannot be edited once saved.</p>
        <Button type="submit" size="sm" pending={add.isPending}>
          {add.isPending ? 'Saving' : 'Save note'}
        </Button>
      </div>
    </form>
  );
}

/** Internal notes on the conversation, newest first. */
export function ConversationNotes({
  conversationId,
  canWrite,
}: {
  conversationId: string;
  canWrite: boolean;
}) {
  const notes = useInfiniteQuery(conversationNotesQueryOptions(conversationId));
  const items = notes.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <div className="grid gap-4">
      {canWrite ? <AddConversationNote conversationId={conversationId} /> : null}
      {notes.isPending ? (
        <ThreadListLoading label="Loading notes" />
      ) : notes.isError ? (
        <ErrorState error={notes.error} onRetry={() => void notes.refetch()} />
      ) : items.length === 0 ? (
        <NoRecordsState
          title="No notes yet"
          description="Notes are for your team: what was agreed, what to follow up. The contact never sees them."
        />
      ) : (
        <>
          <RecordList label="Notes">
            {items.map((note) => (
              <RecordRow key={note.id} className="items-start">
                <StickyNote
                  aria-hidden="true"
                  className="text-faint-foreground mt-0.5 size-4 shrink-0"
                />
                <div className="grid min-w-0 flex-1 gap-1">
                  <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                    <span className="text-foreground font-medium">
                      {note.author?.name ?? 'A former colleague'}
                    </span>
                    <time dateTime={note.createdAt} className="tabular">
                      {formatDateTime(note.createdAt)}
                    </time>
                  </p>
                  <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">
                    {note.text}
                  </p>
                </div>
              </RecordRow>
            ))}
          </RecordList>
          <ShowMore {...notes} failedText="Could not load more notes. Try again." />
        </>
      )}
    </div>
  );
}
