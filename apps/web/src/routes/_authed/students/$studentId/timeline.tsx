import { can, type TimelineEntry } from '@aos/shared';
import { ListSkeleton, Section } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { ArrowRight, History } from 'lucide-react';
import { AddNoteForm } from '@/components/notes/add-note-form';
import { NoteBody } from '@/components/notes/note-body';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { formatDateTime } from '@/lib/format';
import { STUDENT_STAGE_LABELS, timelineActionLabel } from '@/lib/labels';
import { studentTimelineQueryOptions } from '@/lib/students-api';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { pageHead } from '@/lib/page-title';

/**
 * Timeline: everything that happened to the student, newest first. Built by
 * the API from the audit log, stage changes and notes. Nothing in it is edited.
 */
export const Route = createFileRoute('/_authed/students/$studentId/timeline')({
  head: () => pageHead('Timeline', 'Student'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: ({ context, params }) => {
    void context.queryClient
      .infiniteQuery(studentTimelineQueryOptions(params.studentId))
      .catch(ignorePrefetchFailure);
  },
  component: StudentTimeline,
});

type Actor = Extract<TimelineEntry, { kind: 'event' }>['actor'];

function actorName(actor: Actor): string {
  if (actor.kind === 'platform_support') return 'Admissions OS support';
  if (actor.kind === 'student') return 'Student portal';
  return actor.member?.name ?? 'A former colleague';
}

function EntryLine({ entry }: { entry: Exclude<TimelineEntry, { kind: 'note' }> }) {
  return (
    <div className="grid min-w-0 flex-1 gap-1">
      <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 text-[13px]">
        <span className="text-foreground font-medium">{actorName(entry.actor)}</span>
        <time dateTime={entry.at} className="tabular">
          {formatDateTime(entry.at)}
        </time>
      </p>
      {entry.kind === 'stage_change' ? (
        <p className="flex flex-wrap items-center gap-1.5 text-sm">
          <span>Moved the student from</span>
          <span className="font-medium">{STUDENT_STAGE_LABELS[entry.from]}</span>
          <ArrowRight aria-label="to" className="text-muted-foreground size-3.5" />
          <span className="font-medium">{STUDENT_STAGE_LABELS[entry.to]}</span>
        </p>
      ) : (
        <p className="text-sm">{timelineActionLabel(entry.action)}</p>
      )}
    </div>
  );
}

function StudentTimeline() {
  const { studentId } = Route.useParams();
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const timeline = useInfiniteQuery(studentTimelineQueryOptions(studentId));
  const entries = timeline.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <div className="grid gap-8">
      {can(role, 'note.create') ? <AddNoteForm studentId={studentId} /> : null}
      <Section
        title="Timeline"
        description="Newest first. Every change, note and view of a sensitive field."
        card={false}
      >
        {timeline.isPending ? (
          <ListSkeleton rows={5} label="Loading the timeline" />
        ) : timeline.isError ? (
          <ErrorState error={timeline.error} onRetry={() => void timeline.refetch()} />
        ) : entries.length === 0 ? (
          <NoRecordsState
            title="Nothing recorded yet"
            description="Changes, stage moves, notes and advice appear here as they happen."
          />
        ) : (
          <>
            <RecordList label="Timeline">
              {entries.map((entry) => (
                <RecordRow key={`${entry.kind}-${entry.id}`} className="items-start">
                  <History
                    aria-hidden="true"
                    className="text-faint-foreground mt-0.5 size-4 shrink-0"
                  />
                  {entry.kind === 'note' ? (
                    <NoteBody note={entry.note} />
                  ) : (
                    <EntryLine entry={entry} />
                  )}
                </RecordRow>
              ))}
            </RecordList>
            <ShowMore {...timeline} failedText="Could not load more of the timeline. Try again." />
          </>
        )}
      </Section>
    </div>
  );
}
