import {
  can,
  VISA_CASE_OPENS_AT,
  type Application,
  type ApplicationStage,
  type Role,
} from '@aos/shared';
import {
  Badge,
  Button,
  buttonVariants,
  Crumb,
  DescriptionList,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ListSkeleton,
  Page,
  PageHeader,
  Section,
  Skeleton,
  toast,
} from '@aos/ui';
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { ClipboardList, MoreHorizontal, PencilLine, Stamp } from 'lucide-react';
import { useState } from 'react';
import { EditApplicationDialog } from '@/components/applications/application-dialogs';
import { NocSection } from '@/components/applications/noc-section';
import { RemittanceSection } from '@/components/applications/remittance-section';
import {
  explainApplicationRefusal,
  ProviderGateList,
} from '@/components/applications/application-refusal';
import { useApplicationStageNames } from '@/components/applications/stage-names';
import { useApplicationRefresh } from '@/components/applications/use-application-refresh';
import { HeaderSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { StageMenu } from '@/components/stage-menu';
import { ErrorState, NoRecordsState, RecordNotFoundState } from '@/components/states';
import { ApiError } from '@/lib/api-client';
import { APPLICATION_CONFIRM_STAGES, APPLICATION_STAGE_TONES } from '@/lib/application-labels';
import { changeApplicationStage } from '@/lib/applications-actions';
import {
  applicationHistoryQueryOptions,
  applicationKeys,
  applicationQueryOptions,
  applicationStagesQueryOptions,
} from '@/lib/applications-api';
import { formatDateTime, formatIntake } from '@/lib/format';
import { inSentence } from '@/lib/labels';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { openVisaCase } from '@/lib/visa-actions';
import { visaKeys } from '@/lib/visa-api';
import { visaFailureMessage } from '@/lib/visa-errors';
import { pageHead } from '@/lib/page-title';

const applicationsCrumb = (
  <Crumb>
    <Link to="/applications">Applications</Link>
  </Crumb>
);
const loadingCrumbs = (
  <>
    {applicationsCrumb}
    <Crumb current>Application</Crumb>
  </>
);

const NOT_RECORDED = 'Not recorded';
const LINK_CLASS = 'text-primary-ink hover:underline';

/** `/applications/[id]`: one application, its stage, what blocks submitting, and its history. */
export const Route = createFileRoute('/_authed/applications/$applicationId')({
  head: () => pageHead('Application'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'application.read')) return;
    void context.queryClient
      .query(applicationStagesQueryOptions('AU'))
      .catch(ignorePrefetchFailure);
    await context.queryClient.query(applicationQueryOptions(params.applicationId));
  },
  pendingComponent: () => (
    <Page crumbs={loadingCrumbs}>
      <HeaderSkeleton />
      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <Skeleton className="h-80 rounded-lg" />
        <ListSkeleton rows={3} label="Loading the application" />
      </div>
    </Page>
  ),
  errorComponent: ApplicationError,
  component: ApplicationScreen,
});

function ApplicationError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'not_found') {
    return (
      <Page crumbs={loadingCrumbs}>
        <RecordNotFoundState
          title="This application is not available"
          description="It does not exist, or it is for a student you do not work with."
          action={
            <Link
              to="/applications"
              className={buttonVariants({ variant: 'secondary', size: 'sm' })}
            >
              Back to applications
            </Link>
          }
        />
      </Page>
    );
  }
  return <PageError crumbs={loadingCrumbs} error={error} />;
}

function ApplicationScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'application.read')) return <PageNoAccess crumbs={loadingCrumbs} />;
  return <ApplicationBody role={role} />;
}

function ApplicationBody({ role }: { role: Role }) {
  const { applicationId } = Route.useParams();
  const { data: application } = useSuspenseQuery(applicationQueryOptions(applicationId));
  const stageNames = useApplicationStageNames();
  const refresh = useApplicationRefresh();
  const [editing, setEditing] = useState(false);
  const refs = { studentId: application.student.id, providerId: application.provider.id };

  return (
    <Page
      crumbs={
        <>
          {applicationsCrumb}
          <Crumb current>{application.student.fullName}</Crumb>
        </>
      }
    >
      <PageHeader
        title={`${application.student.fullName}: ${application.provider.name}`}
        meta={
          <>
            <Badge tone={APPLICATION_STAGE_TONES[application.stage]} dot>
              {stageNames[application.stage]}
            </Badge>
            <span>{application.courseName}</span>
            <span>{`Intake: ${formatIntake(application.intake)}`}</span>
          </>
        }
        actions={
          <>
            <VisaCaseAction application={application} role={role} />
            {can(role, 'application.pack_read') ? (
              <Link
                to="/applications/$applicationId/pack"
                params={{ applicationId }}
                className={buttonVariants({ variant: 'secondary' })}
              >
                <ClipboardList aria-hidden="true" />
                Application pack
              </Link>
            ) : null}
            {can(role, 'application.stage_change') ? (
              <StageMenu<ApplicationStage>
                nextStages={application.nextStages}
                labels={stageNames}
                change={(stage) => changeApplicationStage(application.id, stage)}
                onChanged={() =>
                  refresh({ applicationId: application.id, studentId: refs.studentId })
                }
                confirm={APPLICATION_CONFIRM_STAGES}
                explainRefusal={(error) => explainApplicationRefusal(refs, error)}
              />
            ) : null}
            {can(role, 'application.update') ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="quiet" size="icon" aria-label="Manage this application">
                    <MoreHorizontal aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setEditing(true)}>
                    <PencilLine aria-hidden="true" />
                    Edit course, intake or reference
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </>
        }
      />
      {application.stage === 'preparing' && application.providerGates.length > 0 ? (
        <div role="note" className="bg-muted mb-6 grid gap-3 rounded-md px-4 py-3">
          <p className="text-[13px] font-medium">
            This application cannot be recorded as submitted until the provider is open for
            applications.
          </p>
          <ProviderGateList gates={application.providerGates} providerId={refs.providerId} />
        </div>
      ) : null}
      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <Section title="Details">
          <DescriptionList items={detailsOf(application)} />
        </Section>
        <StageHistory applicationId={application.id} stageNames={stageNames} />
      </div>
      <div className="mt-8 grid gap-8">
        <NocSection application={application} canManage={can(role, 'noc.manage')} />
        {can(role, 'remittance.read') ? (
          <RemittanceSection application={application} canRecord={can(role, 'remittance.record')} />
        ) : null}
      </div>
      {editing ? (
        <EditApplicationDialog application={application} onClose={() => setEditing(false)} />
      ) : null}
    </Page>
  );
}

/**
 * The way from the application to its visa case: a link once it is open, or
 * the action that opens it when the CoE is issued (`docs/03-workflows.md`, step 8).
 */
function VisaCaseAction({ application, role }: { application: Application; role: Role }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const open = useMutation({
    mutationFn: () => openVisaCase(application.id),
    onSuccess: async (result) => {
      toast.success('Visa case opened');
      await Promise.all(
        [
          applicationKeys.detail(application.id),
          visaKeys.board(),
          visaKeys.stages('AU'),
          visaKeys.student(result.studentId),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      );
      await navigate({ to: '/visa/$visaCaseId', params: { visaCaseId: result.visaCaseId } });
    },
    onError: (error) =>
      toast.error(visaFailureMessage(error, 'Could not open the visa case. Try again.')),
  });

  if (application.visaCaseId && can(role, 'visa.read')) {
    return (
      <Link
        to="/visa/$visaCaseId"
        params={{ visaCaseId: application.visaCaseId }}
        className={buttonVariants({ variant: 'secondary' })}
      >
        <Stamp aria-hidden="true" />
        Visa case
      </Link>
    );
  }
  if (application.visaCaseId || application.stage !== VISA_CASE_OPENS_AT) return null;
  if (!can(role, 'visa.update')) return null;
  return (
    <Button pending={open.isPending} onClick={() => open.mutate()}>
      <Stamp aria-hidden="true" />
      {open.isPending ? 'Opening' : 'Open visa case'}
    </Button>
  );
}

function detailsOf(application: Application) {
  return [
    {
      label: 'Student',
      value: (
        <Link
          to="/students/$studentId/applications"
          params={{ studentId: application.student.id }}
          className={LINK_CLASS}
        >
          {application.student.fullName}
        </Link>
      ),
    },
    {
      label: 'Provider',
      value: (
        <Link
          to="/providers/$providerId"
          params={{ providerId: application.provider.id }}
          className={LINK_CLASS}
        >
          {application.provider.name}
        </Link>
      ),
    },
    { label: 'Course', value: application.courseName },
    { label: 'Course code', value: application.courseCode ?? NOT_RECORDED },
    { label: 'Intake', value: formatIntake(application.intake) },
    { label: 'Provider’s application ID', value: application.externalReference ?? NOT_RECORDED },
    { label: 'Counsellor', value: application.counsellor?.name ?? 'No counsellor' },
    {
      label: 'Documentation officer',
      value: application.documentationOfficer?.name ?? 'Not assigned',
    },
    {
      label: 'Started',
      value: `${formatDateTime(application.createdAt)}, ${application.createdBy?.name ?? 'a former colleague'}`,
    },
  ];
}

function StageHistory({
  applicationId,
  stageNames,
}: {
  applicationId: string;
  stageNames: Record<ApplicationStage, string>;
}) {
  const history = useInfiniteQuery(applicationHistoryQueryOptions(applicationId));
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
                      ? `Started as ${inSentence(stageNames[change.to])}`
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
