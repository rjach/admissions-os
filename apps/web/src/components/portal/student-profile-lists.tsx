import { type StaffStudentProfile } from '@aos/shared';
import { Button, formatIsoDate, ListSkeleton, Section } from '@aos/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { ErrorState, NoRecordsState } from '@/components/states';
import { formatDateTime, formatIntake } from '@/lib/format';
import { studentPortalProfileQueryOptions } from '@/lib/portal-api';
import { revealVisaHistory } from '@/lib/portal-actions';
import { VISA_HISTORY_OUTCOME_LABELS } from '@/lib/portal-labels';
import { studentKeys } from '@/lib/students-api';

/** A revealed history hides itself after this long, like other sensitive values. */
const REVEAL_LIFETIME_MS = 60_000;
const NONE_GIVEN = 'None given';

/** One list from the profile: a heading, then one line per entry, or "None given". */
function ProfileList({ title, lines }: { title: string; lines: ReactNode[] }) {
  return (
    <div className="grid gap-1 px-4 py-3">
      <h3 className="text-muted-foreground text-[13px]">{title}</h3>
      {lines.length === 0 ? (
        <p className="text-muted-foreground text-[13px]">{NONE_GIVEN}</p>
      ) : (
        <ul className="grid gap-1">
          {lines.map((line, index) => (
            <li key={index} className="text-[13px] font-medium break-words">
              {line}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function listsOf(profile: StaffStudentProfile) {
  return [
    {
      title: 'Sponsors',
      lines: profile.sponsors.map(
        (sponsor) => `${sponsor.name}, ${sponsor.relationship}, ${sponsor.phone}`,
      ),
    },
    {
      title: 'Education',
      lines: profile.education.map((entry) =>
        [
          entry.level,
          entry.institution,
          entry.yearCompleted === null
            ? 'Still studying'
            : `Completed ${String(entry.yearCompleted)}`,
          entry.result,
        ]
          .filter(Boolean)
          .join(', '),
      ),
    },
    {
      title: 'Work',
      lines: profile.work.map(
        (job) =>
          `${job.role}, ${job.employer}, ${formatIntake(job.from)} to ${job.to ? formatIntake(job.to) : 'now'}`,
      ),
    },
    {
      title: 'English and other tests',
      lines: profile.tests.map(
        (test) => `${test.testName}, ${test.score}, taken ${formatIsoDate(test.takenOn)}`,
      ),
    },
    {
      title: 'Travel',
      lines: profile.travel.map((trip) => `${trip.country}, ${trip.purpose}, ${String(trip.year)}`),
    },
  ];
}

/**
 * The student's visa history, masked until someone with the right asks to
 * see it. Each reveal is audited and shows on the timeline; the answer lives
 * only in this control and hides itself after a minute.
 */
function VisaHistory({
  studentId,
  summary,
  canReveal,
}: {
  studentId: string;
  summary: StaffStudentProfile['visaHistory'];
  canReveal: boolean;
}) {
  const queryClient = useQueryClient();
  const reveal = useMutation({
    mutationFn: () => revealVisaHistory(studentId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: studentKeys.timeline(studentId) }),
  });
  const shown = reveal.data;
  const hide = reveal.reset;

  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(hide, REVEAL_LIFETIME_MS);
    return () => window.clearTimeout(timer);
  }, [shown, hide]);

  if (!summary.isSet || summary.count === 0) {
    return <ProfileList title="Visa history" lines={[]} />;
  }
  return (
    <div className="grid gap-2 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-muted-foreground text-[13px]">Visa history</h3>
        {canReveal ? (
          shown ? (
            <Button variant="quiet" size="sm" onClick={() => reveal.reset()}>
              <EyeOff aria-hidden="true" />
              Hide the visa history
            </Button>
          ) : (
            <Button
              variant="quiet"
              size="sm"
              pending={reveal.isPending}
              onClick={() => reveal.mutate()}
            >
              <Eye aria-hidden="true" />
              Show the visa history
            </Button>
          )
        ) : null}
      </div>
      {shown ? (
        <ul className="grid gap-2">
          {shown.visaHistory.map((entry, index) => (
            <li key={index} className="grid gap-0.5 text-[13px]">
              <span className="font-medium break-words">
                {`${entry.country}, ${entry.visaType}, ${String(entry.year)}: ${VISA_HISTORY_OUTCOME_LABELS[entry.outcome]}`}
              </span>
              {entry.refusalNote ? (
                <span className="text-muted-foreground break-words whitespace-pre-wrap">
                  {entry.refusalNote}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground text-[13px]">
          {summary.count === 1 ? '1 entry, masked' : `${String(summary.count)} entries, masked`}
        </p>
      )}
      {reveal.isError ? (
        <p role="alert" className="text-destructive text-[13px]">
          Could not show it. Try again.
        </p>
      ) : null}
    </div>
  );
}

/** What the student wrote about themselves in the portal. Staff read it; they do not edit it. */
export function StudentProfileLists({
  studentId,
  canReveal,
}: {
  studentId: string;
  canReveal: boolean;
}) {
  const profile = useQuery(studentPortalProfileQueryOptions(studentId));
  return (
    <Section
      title="From the student"
      description={
        profile.data?.updatedAt
          ? `What the student wrote in the portal, as they wrote it. Last saved ${formatDateTime(profile.data.updatedAt)}. Visa history is masked; showing it is recorded on the timeline.`
          : 'What the student writes in the portal about sponsors, education, work, tests, travel and visas.'
      }
      card={profile.isSuccess && profile.data.updatedAt !== null}
    >
      {profile.isPending ? (
        <ListSkeleton rows={6} label="Loading what the student wrote" />
      ) : profile.isError ? (
        <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />
      ) : profile.data.updatedAt === null ? (
        <NoRecordsState
          title="Nothing from the student yet"
          description="Once the student fills in their profile in the portal, their sponsors, education, work, tests, travel and visa history appear here."
        />
      ) : (
        <div className="divide-y">
          {listsOf(profile.data).map((list) => (
            <ProfileList key={list.title} title={list.title} lines={list.lines} />
          ))}
          <VisaHistory
            studentId={studentId}
            summary={profile.data.visaHistory}
            canReveal={canReveal}
          />
        </div>
      )}
    </Section>
  );
}
