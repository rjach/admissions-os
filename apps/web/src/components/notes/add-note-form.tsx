import { NoteTextSchema, type WRITABLE_NOTE_KINDS } from '@aos/shared';
import {
  Button,
  Field,
  FormMessage,
  SegmentedControl,
  Textarea,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { studentKeys } from '@/lib/students-api';
import { addStudentNote } from '@/lib/students-actions';
import { failureSentence } from '@/lib/restricted-errors';

type WritableKind = (typeof WRITABLE_NOTE_KINDS)[number];

const KIND_OPTIONS = [
  { value: 'note', label: 'Note' },
  { value: 'advice', label: 'Advice given' },
] as const;

const KIND_HINTS: Record<WritableKind, string> = {
  note: 'For your colleagues. The student does not see it.',
  advice: 'What you advised the student, in your words. Kept as the record of what they were told.',
};

/**
 * Adds a note or a record of advice to a student. Notes cannot be edited once
 * saved, so the form says so; a correction is a new note.
 */
export function AddNoteForm({ studentId }: { studentId: string }) {
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<WritableKind>('note');
  const [text, setText] = useState('');
  const [error, setError] = useLiveErrors<string | undefined>(undefined, errorNow, [text]);
  const add = useMutation({
    mutationFn: () => addStudentNote(studentId, { kind, text }),
    onSuccess: async () => {
      toast.success(kind === 'advice' ? 'Advice recorded' : 'Note added');
      setText('');
      setError(undefined);
      await queryClient.invalidateQueries({ queryKey: studentKeys.timeline(studentId) });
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
      <SegmentedControl
        aria-label="Kind of note"
        size="sm"
        className="sm:w-72"
        value={kind}
        onChange={setKind}
        options={KIND_OPTIONS}
      />
      <Field
        label={kind === 'advice' ? 'Advice given' : 'Note'}
        hint={KIND_HINTS[kind]}
        error={error}
      >
        <Textarea
          placeholder={kind === 'advice' ? 'What you advised' : 'Write a note for colleagues'}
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
          {add.isPending ? 'Saving' : 'Save'}
        </Button>
      </div>
    </form>
  );
}
