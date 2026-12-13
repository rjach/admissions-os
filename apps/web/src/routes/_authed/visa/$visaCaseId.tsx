import {
  can,
  VISA_CLOSED_STAGES,
  VISA_PREPARATION_STAGES,
  type Role,
  type VisaCase,
  type VisaStage,
} from '@aos/shared';
import {
  Badge,
  buttonVariants,
  Crumb,
  DescriptionList,
  ListSkeleton,
  Page,
  PageHeader,
  Section,
  Skeleton,
} from '@aos/ui';
import { useInfiniteQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { lazy, Suspense, useState } from 'react';
import { HeaderSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { StageMenu } from '@/components/stage-menu';
import { ErrorState, NoRecordsState, RecordNotFoundState } from '@/components/states';
import { KeyDates } from '@/components/visa/key-dates';
import { explainVisaRefusal, LodgeGateList } from '@/components/visa/lodge-gates';
import { useVisaRefresh } from '@/components/visa/use-visa-refresh';
import { useVisaStageNames } from '@/components/visa/use-visa-stage-names';
import { VisaChecklist } from '@/components/visa/visa-checklist';
import {
  moveNeedsInput,
  plainMove,
  VisaMoveDialog,
  type VisaMoveWithInput,
} from '@/components/visa/visa-move-dialog';
import { ApiError } from '@/lib/api-client';
import { checklistQueryOptions } from '@/lib/documents-api';
import { formatDateTime, formatIntake } from '@/lib/format';
import { inSentence } from '@/lib/labels';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { changeVisaStage } from '@/lib/visa-actions';
import {
  visaCaseQueryOptions,
  visaHistoryQueryOptions,
  visaStagesQueryOptions,
} from '@/lib/visa-api';
import { VISA_CONFIRM_STAGES, VISA_STAGE_TONES } from '@/lib/visa-labels';
import { pageHead } from '@/lib/page-title';

// The worksheet is the largest part of the page and is opened on request, so it loads on first use.
const FundsWorksheetPanel = lazy(() => import('@/components/visa/funds-worksheet'));

const visaCrumb = (
  <Crumb>
    <Link to="/visa">Visa</Link>
  </Crumb>
);
const loadingCrumbs = (
  <>
    {visaCrumb}
    <Crumb current>Visa case</Crumb>
  </>
);
const LINK_CLASS = 'text-primary-ink hover:underline';

/** `/visa/[id]`: one visa case, its stage, key dates, checklist, funds worksheet and history. */
export const Route = createFileRoute('/_authed/visa/$visaCaseId')({
  head: () => pageHead('Visa case'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'visa.read')) return;
    const visaCase = context.queryClient.query(visaCaseQueryOptions(params.visaCaseId));
    // The checklist is a region of its own and never holds the page.
    void visaCase
      .then((loaded) =>
        can(context.session.role, 'document.read')
          ? context.queryClient.query(checklistQueryOptions(loaded.student.id))
          : undefined,
      )
      .catch(ignorePrefetchFailure);
    await Promise.all([visaCase, context.queryClient.query(visaStagesQueryOptions('AU'))]);
  },
  pendingComponent: () => (
    <Page crumbs={loadingCrumbs}>
      <HeaderSkeleton />
      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <Skeleton className="h-80 rounded-lg" />
        <ListSkeleton rows={3} label="Loading the visa case" />
      </div>
    </Page>
  ),
  errorComponent: VisaCaseError,
  component: VisaCaseScreen,
});

function VisaCaseError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'not_found') {
    return (
      <Page crumbs={loadingCrumbs}>
        <RecordNotFoundState
          title="This visa case is not available"
          description="It does not exist, or it is for a student you do not work with."
          action={
            <Link to="/visa" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              Back to visa
            </Link>
          }
        />
      </Page>
    );
  }
  return <PageError crumbs={loadingCrumbs} error={error} />;
}

function VisaCaseScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'visa.read')) return <PageNoAccess crumbs={loadingCrumbs} />;
  return <VisaCaseBody role={role} />;
}

function isClosed(stage: VisaStage): boolean {
  return VISA_CLOSED_STAGES.some((closed) => closed === stage);
}

function isPreparing(stage: VisaStage): boolean {
  return VISA_PREPARATION_STAGES.some((preparation) => preparation === stage);
}

function VisaCaseBody({ role }: { role: Role }) {
  const { visaCaseId } = Route.useParams();
  const { data: visaCase } = useSuspenseQuery(visaCaseQueryOptions(visaCaseId));
  const stageNames = useVisaStageNames();
  const refresh = useVisaRefresh();
  const [asking, setAsking] = useState<VisaMoveWithInput | null>(null);
  const studentId = visaCase.student.id;

  return (
    <Page
      crumbs={
        <>
          {visaCrumb}
          <Crumb current>{visaCase.student.fullName}</Crumb>
        </>
      }
    >
      <PageHeader
        title={`${visaCase.student.fullName}: ${visaCase.provider.name}`}
        meta={
          <>
            <Badge tone={VISA_STAGE_TONES[visaCase.stage]} dot>
              {stageNames[visaCase.stage]}
            </Badge>
            <span>{visaCase.application.courseName}</span>
            <span>{`Intake: ${formatIntake(visaCase.application.intake)}`}</span>
          </>
        }
        actions={
          can(role, 'visa.stage_change') ? (
            <StageMenu<VisaStage>
              nextStages={visaCase.nextStages}
              labels={stageNames}
              change={(stage) => changeVisaStage(visaCase.id, plainMove(stage))}
              onChanged={() => refresh({ visaCaseId: visaCase.id, studentId })}
              confirm={VISA_CONFIRM_STAGES}
              explainRefusal={(error) => explainVisaRefusal(studentId, error)}
              askFor={(stage) => {
                if (!moveNeedsInput(visaCase, stage)) return false;
                setAsking(stage);
                return true;
              }}
            />
          ) : null
        }
      />
      <LodgeGateNote visaCase={visaCase} stageNames={stageNames} />
      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="grid min-w-0 content-start gap-8">
          <KeyDates visaCase={visaCase} role={role} isOpen={!isClosed(visaCase.stage)} />
          <Suspense fallback={<Skeleton className="h-40 rounded-lg" />}>
            <FundsWorksheetPanel visaCase={visaCase} role={role} />
          </Suspense>
          {can(role, 'document.read') ? <VisaChecklist studentId={studentId} /> : null}
        </div>
        <div className="grid min-w-0 content-start gap-8">
          <Section title="Details">
            <DescriptionList items={detailsOf(visaCase)} />
          </Section>
          <StageHistory visaCaseId={visaCase.id} stageNames={stageNames} />
        </div>
      </div>
      {asking ? (
        <VisaMoveDialog
          visaCase={visaCase}
          stage={asking}
          stageName={stageNames[asking]}
          onClose={() => setAsking(null)}
        />
      ) : null}
    </Page>
  );
}

/** While the file is prepared: what still stands between it and the sign-off. */
function LodgeGateNote({
  visaCase,
  stageNames,
}: {
  visaCase: VisaCase;
  stageNames: Record<VisaStage, string>;
}) {
  if (!isPreparing(visaCase.stage) || visaCase.lodgeGates.length === 0) return null;
  return (
    <div role="note" className="bg-muted mb-6 grid gap-3 rounded-md px-4 py-3">
      <p className="text-[13px] font-medium">
        {`Before the file can be signed off as ${inSentence(stageNames.ready_to_lodge)}, a named person completes each step below.`}
      </p>
      <LodgeGateList gates={visaCase.lodgeGates} studentId={visaCase.student.id} />
    </div>
  );
}

function detailsOf(visaCase: VisaCase) {
  return [
    {
      label: 'Student',
      value: (
        <Link
          to="/students/$studentId/visa"
          params={{ studentId: visaCase.student.id }}
          className={LINK_CLASS}
        >
          {visaCase.student.fullName}
        </Link>
      ),
    },
    {
      label: 'Application',
      value: (
        <Link
          to="/applications/$applicationId"
          params={{ applicationId: visaCase.application.id }}
          className={LINK_CLASS}
        >
          {`${visaCase.provider.name}, ${visaCase.application.courseName}`}
        </Link>
      ),
    },
    { label: 'Counsellor', value: visaCase.counsellor?.name ?? 'No counsellor' },
    {
      label: 'Documentation officer',
      value: visaCase.documentationOfficer?.name ?? 'Not assigned',
    },
    { label: 'Country pack', value: `${visaCase.pack.code} ${visaCase.pack.version}` },
    {
      label: 'Opened',
      value: `${formatDateTime(visaCase.createdAt)}, ${visaCase.openedBy?.name ?? 'a former colleague'}`,
    },
  ];
}

function StageHistory({
  visaCaseId,
  stageNames,
}: {
  visaCaseId: string;
  stageNames: Record<VisaStage, string>;
}) {
  const history = useInfiniteQuery(visaHistoryQueryOptions(visaCaseId));
  return (
    <Section title="History" card={false}>
      {history.isPending ? (
        <ListSkeleton rows={3} label="Loading the history" />
      ) : history.isError ? (
        <ErrorState error={history.error} onRetry={() => void history.refetch()} />
      ) : history.data.pages[0]?.items.length === 0 ? (
        <NoRecordsState
          title="No stage changes yet"
          description="Each move between stages appears here with who made it."
        />
      ) : (
        <>
          <RecordList label="Stage changes">
            {history.data.pages
              .flatMap((page) => page.items)
              .map((change) => (
                <RecordRow key={change.id} className="grid gap-0.5">
                  <span className="text-[13px] font-medium">
                    {change.from === null
                      ? `Opened at ${inSentence(stageNames[change.to])}`
                      : `Moved to ${inSentence(stageNames[change.to])}`}
                  </span>
                  <span className="text-muted-foreground tabular text-xs">
                    {`${formatDateTime(change.at)}, ${change.changedBy?.name ?? 'a former colleague'}`}
                  </span>
                </RecordRow>
              ))}
          </RecordList>
          <ShowMore {...history} failedText="Could not load more history. Try again." />
        </>
      )}
    </Section>
  );
}
