import { can, type GrievanceStatus, type Role } from '@aos/shared';
import {
  Badge,
  Button,
  buttonVariants,
  Crumb,
  DescriptionList,
  formatIsoDate,
  ListSkeleton,
  Page,
  PageHeader,
  Section,
} from '@aos/ui';
import { useInfiniteQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { CircleCheck, CircleX, Play, UserRoundPlus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { RecordSkeleton } from '@/components/compliance/compliance-skeletons';
import {
  AddStepForm,
  AssignGrievanceDialog,
  GrievanceStatusDialog,
  ResolveGrievanceDialog,
} from '@/components/compliance/grievance-actions';
import { PageError, PageNoAccess } from '@/components/page-states';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState, RecordNotFoundState } from '@/components/states';
import { ApiError } from '@/lib/api-client';
import { grievanceQueryOptions, grievanceStepsQueryOptions } from '@/lib/compliance-api';
import {
  GRIEVANCE_CHANNEL_LABELS,
  GRIEVANCE_STATUS_LABELS,
  GRIEVANCE_STATUS_TONES,
} from '@/lib/compliance-labels';
import { formatDateTime } from '@/lib/format';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { pageHead } from '@/lib/page-title';

const listCrumbs = (
  <>
    <Crumb>
      <Link to="/compliance">Compliance</Link>
    </Crumb>
    <Crumb>
      <Link to="/compliance/grievances">Grievances</Link>
    </Crumb>
  </>
);
const loadingCrumbs = (
  <>
    {listCrumbs}
    <Crumb current>Complaint</Crumb>
  </>
);

/** `/compliance/grievances/[id]`: one complaint, its steps, and what a manager may do next. */
export const Route = createFileRoute('/_authed/compliance/grievances/$grievanceId')({
  head: () => pageHead('Grievance', 'Compliance'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'grievance.work_assigned')) return;
    void context.queryClient
      .infiniteQuery(grievanceStepsQueryOptions(params.grievanceId))
      .catch(ignorePrefetchFailure);
    await context.queryClient.query(grievanceQueryOptions(params.grievanceId));
  },
  pendingComponent: () => <RecordSkeleton crumbs={loadingCrumbs} label="Loading the complaint" />,
  errorComponent: GrievanceError,
  component: GrievanceScreen,
});

function GrievanceError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'not_found') {
    return (
      <Page crumbs={loadingCrumbs}>
        <RecordNotFoundState
          title="This complaint is not available"
          description="It does not exist, or it is not one you can see. Complaints are visible to managers and to the person assigned."
          action={
            <Link
              to="/compliance/grievances"
              className={buttonVariants({ variant: 'secondary', size: 'sm' })}
            >
              Back to grievances
            </Link>
          }
        />
      </Page>
    );
  }
  return <PageError crumbs={loadingCrumbs} error={error} />;
}

function GrievanceScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'grievance.work_assigned')) return <PageNoAccess crumbs={loadingCrumbs} />;
  return <GrievanceBody role={role} />;
}

type OpenDialog =
  { kind: 'assign' } | { kind: 'status'; to: 'in_progress' | 'closed' } | { kind: 'resolve' };

const MOVE_BUTTONS: Record<
  Exclude<GrievanceStatus, 'open'>,
  { label: string; icon: ReactNode; dialog: OpenDialog }
> = {
  in_progress: {
    label: 'Mark in progress',
    icon: <Play aria-hidden="true" />,
    dialog: { kind: 'status', to: 'in_progress' },
  },
  resolved: {
    label: 'Resolve',
    icon: <CircleCheck aria-hidden="true" />,
    dialog: { kind: 'resolve' },
  },
  closed: {
    label: 'Close',
    icon: <CircleX aria-hidden="true" />,
    dialog: { kind: 'status', to: 'closed' },
  },
};

function GrievanceBody({ role }: { role: Role }) {
  const { grievanceId } = Route.useParams();
  const { data: grievance } = useSuspenseQuery(grievanceQueryOptions(grievanceId));
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const managing = can(role, 'grievance.manage');
  const close = () => setDialog(null);
  const crumbs = (
    <>
      {listCrumbs}
      <Crumb current>{`Received ${formatIsoDate(grievance.receivedOn)}`}</Crumb>
    </>
  );
  const moves = grievance.nextStatuses.flatMap((status) =>
    status === 'open' ? [] : [{ status, ...MOVE_BUTTONS[status] }],
  );

  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title={`Complaint received ${formatIsoDate(grievance.receivedOn)}`}
        meta={
          <>
            <Badge tone={GRIEVANCE_STATUS_TONES[grievance.status]} dot>
              {GRIEVANCE_STATUS_LABELS[grievance.status]}
            </Badge>
            <span>{GRIEVANCE_CHANNEL_LABELS[grievance.channel]}</span>
            <span>{grievance.branch.name}</span>
          </>
        }
        actions={
          managing ? (
            <>
              {grievance.status === 'closed' ? null : (
                <Button variant="secondary" onClick={() => setDialog({ kind: 'assign' })}>
                  <UserRoundPlus aria-hidden="true" />
                  {grievance.assignee ? 'Reassign' : 'Assign'}
                </Button>
              )}
              {moves.map((move) => (
                <Button
                  key={move.status}
                  variant={move.status === 'resolved' ? 'default' : 'secondary'}
                  onClick={() => setDialog(move.dialog)}
                >
                  {move.icon}
                  {move.label}
                </Button>
              ))}
            </>
          ) : null
        }
      />
      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="grid content-start gap-8">
          <Section title="What the complaint is about">
            <p className="px-4 py-3 text-[13px] leading-relaxed break-words whitespace-pre-wrap">
              {grievance.summary}
            </p>
          </Section>
          {grievance.resolution ? (
            <Section
              title="Resolution"
              description={
                grievance.resolvedOn
                  ? `Resolved on ${formatIsoDate(grievance.resolvedOn)}${grievance.resolvedBy ? ` by ${grievance.resolvedBy.name}` : ''}.`
                  : undefined
              }
            >
              <p className="px-4 py-3 text-[13px] leading-relaxed break-words whitespace-pre-wrap">
                {grievance.resolution}
              </p>
            </Section>
          ) : null}
          <Section
            title="Steps"
            description="Every step taken, oldest first. Steps are kept as written."
          >
            <div className="grid gap-4 p-4">
              <StepList grievanceId={grievanceId} />
              {grievance.status === 'closed' ? (
                <p className="text-muted-foreground text-[13px]">
                  This complaint is closed. No more steps can be added.
                </p>
              ) : (
                <AddStepForm grievanceId={grievanceId} />
              )}
            </div>
          </Section>
        </div>
        <Section title="Details">
          <DescriptionList
            items={[
              { label: 'Complainant', value: <Complainant grievance={grievance} role={role} /> },
              {
                label: 'Assigned to',
                value: grievance.assignee ? grievance.assignee.name : 'Not assigned',
              },
              {
                label: 'Recorded by',
                value: grievance.recordedBy
                  ? `${grievance.recordedBy.name}, ${formatDateTime(grievance.createdAt)}`
                  : formatDateTime(grievance.createdAt),
              },
            ]}
          />
        </Section>
      </div>
      {dialog?.kind === 'assign' ? (
        <AssignGrievanceDialog
          grievanceId={grievanceId}
          assignee={grievance.assignee}
          onClose={close}
        />
      ) : null}
      {dialog?.kind === 'status' ? (
        <GrievanceStatusDialog grievanceId={grievanceId} to={dialog.to} onClose={close} />
      ) : null}
      {dialog?.kind === 'resolve' ? (
        <ResolveGrievanceDialog
          grievanceId={grievanceId}
          receivedOn={grievance.receivedOn}
          onClose={close}
        />
      ) : null}
    </Page>
  );
}

/** A student complainant is named by ID only: those who may see the student open the record. */
function Complainant({
  grievance,
  role,
}: {
  grievance: {
    student: { id: string } | null;
    complainantName: string | null;
    complainantContact: string | null;
  };
  role: Role;
}) {
  if (grievance.student) {
    return can(role, 'student.read') ? (
      <Link
        to="/students/$studentId"
        params={{ studentId: grievance.student.id }}
        className="text-primary-ink hover:underline"
      >
        Open the student’s record
      </Link>
    ) : (
      'A student of the consultancy'
    );
  }
  return (
    <span className="grid gap-0.5">
      <span>{grievance.complainantName ?? 'Not recorded'}</span>
      {grievance.complainantContact ? (
        <span className="text-muted-foreground font-normal">{grievance.complainantContact}</span>
      ) : null}
    </span>
  );
}

const STEP_KIND_TEXT = {
  note: 'Note',
  status_change: 'Status changed',
  assignment: 'Assigned',
  resolution: 'Resolved',
} as const;

function stepHeadline(step: {
  kind: keyof typeof STEP_KIND_TEXT;
  toStatus: GrievanceStatus | null;
  assignee: { name: string } | null;
}): string {
  if (step.kind === 'status_change' && step.toStatus) {
    return `Status changed to ${GRIEVANCE_STATUS_LABELS[step.toStatus].toLowerCase()}`;
  }
  if (step.kind === 'assignment' && step.assignee) return `Assigned to ${step.assignee.name}`;
  return STEP_KIND_TEXT[step.kind];
}

function StepList({ grievanceId }: { grievanceId: string }) {
  const steps = useInfiniteQuery(grievanceStepsQueryOptions(grievanceId));
  if (steps.isPending) return <ListSkeleton rows={3} label="Loading the steps" />;
  if (steps.isError) return <ErrorState error={steps.error} onRetry={() => void steps.refetch()} />;
  const items = steps.data.pages.flatMap((page) => page.items);
  if (items.length === 0) {
    return (
      <NoRecordsState
        title="No steps yet"
        description="Add what was done or said, such as a call back to the person who complained."
      />
    );
  }
  return (
    <>
      <RecordList label="Steps">
        {items.map((step) => (
          <RecordRow key={step.id} className="grid gap-1">
            <span className="text-[13px] font-medium">{stepHeadline(step)}</span>
            {step.text ? (
              <span className="text-[13px] leading-relaxed break-words whitespace-pre-wrap">
                {step.text}
              </span>
            ) : null}
            <span className="text-muted-foreground text-xs">
              {step.by
                ? `${step.by.name}, ${formatDateTime(step.createdAt)}`
                : formatDateTime(step.createdAt)}
            </span>
          </RecordRow>
        ))}
      </RecordList>
      <ShowMore {...steps} failedText="Could not load more steps. Try again." />
    </>
  );
}
