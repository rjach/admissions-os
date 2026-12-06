import { type Note } from '@aos/shared';
import { Badge } from '@aos/ui';
import { formatDateTime } from '@/lib/format';
import { NOTE_KIND_LABELS } from '@/lib/labels';

const NOTE_KIND_TONES = { note: 'neutral', advice: 'primary', contact: 'warning' } as const;

/**
 * One note as written. Plain text only, with its line breaks kept: notes are
 * typed by people and are never rendered as HTML.
 */
export function NoteBody({ note }: { note: Note }) {
  return (
    <div className="grid min-w-0 flex-1 gap-1">
      <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
        <Badge tone={NOTE_KIND_TONES[note.kind]}>{NOTE_KIND_LABELS[note.kind]}</Badge>
        <span className="text-foreground font-medium">
          {note.author?.name ?? 'A former colleague'}
        </span>
        <time dateTime={note.createdAt} className="tabular">
          {formatDateTime(note.createdAt)}
        </time>
      </p>
      <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">{note.text}</p>
    </div>
  );
}
