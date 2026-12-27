import { can } from '@aos/shared';
import { Badge, buttonVariants, formatIsoDate, ListLoading, Section } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoAccessState, NoRecordsState } from '@/components/states';
import { useVisaStageNames } from '@/components/visa/use-visa-stage-names';
import { formatIntake } from '@/lib/format';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { studentVisaCasesQueryOptions, visaStagesQueryOptions } from '@/lib/visa-api';
import { VISA_STAGE_TONES } from '@/lib/visa-labels';
import { pageHead } from '@/lib/page-title';

/** Visa: the student's visa cases with their stage, and where a case comes from when there is none. */
export const Route = createFileRoute('/_authed/students/$studentId/visa')({
  head: () => pageHead('Visa', 'Student'),
  codeSplitGroupings: [['loader'], ['component']],
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'visa.read')) return;
    // The cases start loading and are not waited for: the tab shows its own loading state meanwhile.
    void context.queryClient
      .infiniteQuery(studentVisaCasesQueryOptions(params.studentId))
      .catch(ignorePrefetchFailure);
    // Stage names come from the pack; there is no list of our own to fall back on.
    await context.queryClient.query(visaStagesQueryOptions('AU'));
  },
  pendingComponent: () => <ListLoading rows={1} label="Loading visa cases" />,
  errorComponent: ({ error, reset }) => <ErrorState error={error} onRetry={reset} />,
  component: StudentVisa,
});

function StudentVisa() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'visa.read')) return <NoAccessState />;
  return (
    <Section
      title="Visa"
      description="The student’s visa case: checklist, funds worksheet, key dates and decision."
      card={false}
    >
      <VisaCaseList canOpenApplications={can(role, 'application.read')} />
    </Section>
  );
}

function VisaCaseList({ canOpenApplications }: { canOpenApplications: boolean }) {
  const { studentId } = Route.useParams();
  const cases = useInfiniteQuery(studentVisaCasesQueryOptions(studentId));
  const stageNames = useVisaStageNames();
  if (cases.isPending) return <ListLoading rows={1} label="Loading visa cases" />;
  if (cases.isError) {
    return <ErrorState error={cases.error} onRetry={() => void cases.refetch()} />;
  }
  const items = cases.data.pages.flatMap((page) => page.items);
  if (items.length === 0) {
    return (
      <NoRecordsState
        title="No visa case yet"
        description="A visa case opens from one of the student’s applications once its CoE is issued. Open it from that application’s page."
        action={
          canOpenApplications ? (
            <Link
              to="/students/$studentId/applications"
              params={{ studentId }}
              className={buttonVariants({ variant: 'secondary', size: 'sm' })}
            >
              Open the applications
            </Link>
          ) : undefined
        }
      />
    );
  }
  return (
    <>
      <RecordList label="Visa cases">
        {items.map((visaCase) => (
          <RecordRow key={visaCase.id} className="flex-wrap sm:flex-nowrap">
            <div className="min-w-0 flex-1">
              <Link
                to="/visa/$visaCaseId"
                params={{ visaCaseId: visaCase.id }}
                className="block truncate text-sm font-medium hover:underline"
              >
                {visaCase.provider.name}
              </Link>
              <p className="text-muted-foreground tabular truncate text-[13px]">
                {`${visaCase.application.courseName} · ${formatIntake(visaCase.application.intake)}`}
              </p>
              {visaCase.furtherInformationDueOn ? (
                <p className="tabular text-[13px] font-medium">
                  {`Reply due ${formatIsoDate(visaCase.furtherInformationDueOn)}`}
                </p>
              ) : null}
            </div>
            <Badge tone={VISA_STAGE_TONES[visaCase.stage]} dot>
              {stageNames[visaCase.stage]}
            </Badge>
          </RecordRow>
        ))}
      </RecordList>
      <ShowMore {...cases} failedText="Could not load more visa cases. Try again." />
    </>
  );
}
