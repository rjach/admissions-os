import { can, CONVERTIBLE_LEAD_STAGES, type Lead, type LeadStage, type Role } from '@aos/shared';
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
} from '@aos/ui';
import { useInfiniteQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { GraduationCap, MoreHorizontal, PencilLine, PhoneCall, UserCog } from 'lucide-react';
import { useState } from 'react';
import { AssignLeadDialog } from '@/components/leads/assign-lead-dialog';
import { ConvertLeadDialog } from '@/components/leads/convert-lead-dialog';
import { EditLeadDialog } from '@/components/leads/edit-lead-dialog';
import { RecordContactDialog } from '@/components/leads/record-contact-dialog';
import { useLeadRefresh } from '@/components/leads/use-lead-refresh';
import { NoteBody } from '@/components/notes/note-body';
import { HeaderSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { useBranchNames } from '@/components/pickers';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { StageMenu } from '@/components/stage-menu';
import { ErrorState, NoRecordsState, RecordNotFoundState } from '@/components/states';
import { RecordTasks } from '@/components/tasks/record-tasks';
import { ApiError } from '@/lib/api-client';
import { formatDate, formatDateTime, formatIntake } from '@/lib/format';
import {
  DESTINATION_LABELS,
  LEAD_SOURCE_LABELS,
  LEAD_STAGE_LABELS,
  LEAD_STAGE_TONES,
  STUDY_LEVEL_LABELS,
} from '@/lib/labels';
import { leadNotesQueryOptions, leadQueryOptions } from '@/lib/leads-api';
import { changeLeadStage } from '@/lib/leads-actions';
import { branchPickerQueryOptions } from '@/lib/organisation-api';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { pageHead } from '@/lib/page-title';

const leadsCrumb = (
  <Crumb>
    <Link to="/leads">Leads</Link>
  </Crumb>
);
const loadingCrumbs = (
  <>
    {leadsCrumb}
    <Crumb current>Enquiry</Crumb>
  </>
);

export const Route = createFileRoute('/_authed/leads/$leadId')({
  head: () => pageHead('Lead'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'lead.read')) return;
    void context.queryClient.query(branchPickerQueryOptions).catch(ignorePrefetchFailure);
    void context.queryClient
      .infiniteQuery(leadNotesQueryOptions(params.leadId))
      .catch(ignorePrefetchFailure);
    await context.queryClient.query(leadQueryOptions(params.leadId));
  },
  pendingComponent: LeadSkeleton,
  errorComponent: LeadError,
  component: LeadScreen,
});

function LeadSkeleton() {
  return (
    <Page crumbs={loadingCrumbs}>
      <HeaderSkeleton />
      <div className="grid gap-6 md:grid-cols-2">
        <ListSkeleton rows={4} label="Loading the enquiry" />
        <ListSkeleton rows={3} label="Loading notes" />
      </div>
    </Page>
  );
}

function LeadError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'not_found') {
    return (
      <Page crumbs={loadingCrumbs}>
        <RecordNotFoundState
          title="This enquiry is not available"
          description="It does not exist, or it is not one you can see. Leads are shown to their owner and their branch."
          action={
            <Link to="/leads" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              Back to leads
            </Link>
          }
        />
      </Page>
    );
  }
  return <PageError crumbs={loadingCrumbs} error={error} />;
}

function LeadScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'lead.read')) return <PageNoAccess crumbs={loadingCrumbs} />;
  return <LeadBody role={role} />;
}

type OpenDialog = 'contact' | 'convert' | 'assign' | 'edit' | null;

function isConvertible(lead: Lead, role: Role): boolean {
  return (
    can(role, 'lead.convert') &&
    lead.studentId === null &&
    CONVERTIBLE_LEAD_STAGES.includes(lead.stage)
  );
}

function LeadBody({ role }: { role: Role }) {
  const { leadId } = Route.useParams();
  const { data: lead } = useSuspenseQuery(leadQueryOptions(leadId));
  const refresh = useLeadRefresh(leadId);
  const branchName = useBranchNames();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const canUpdate = can(role, 'lead.update') && lead.stage !== 'converted';
  const canAssign = can(role, 'lead.assign') && lead.stage !== 'converted';

  return (
    <Page
      crumbs={
        <>
          {leadsCrumb}
          <Crumb current>{lead.fullName}</Crumb>
        </>
      }
    >
      <PageHeader
        title={lead.fullName}
        meta={
          <>
            <Badge tone={LEAD_STAGE_TONES[lead.stage]} dot>
              {LEAD_STAGE_LABELS[lead.stage]}
            </Badge>
            <span>{LEAD_SOURCE_LABELS[lead.source]}</span>
            <span>{branchName(lead.branchId)}</span>
            <span>{lead.owner ? `Owner: ${lead.owner.name}` : 'Unassigned'}</span>
          </>
        }
        actions={
          <>
            {canUpdate ? (
              <StageMenu<LeadStage>
                nextStages={lead.nextStages}
                labels={LEAD_STAGE_LABELS}
                change={(stage) => changeLeadStage(lead.id, stage)}
                onChanged={refresh}
              />
            ) : null}
            {canUpdate ? (
              <Button variant="secondary" onClick={() => setDialog('contact')}>
                <PhoneCall aria-hidden="true" />
                Record contact
              </Button>
            ) : null}
            {isConvertible(lead, role) ? (
              <Button onClick={() => setDialog('convert')}>
                <GraduationCap aria-hidden="true" />
                Convert to student
              </Button>
            ) : null}
            {canUpdate || canAssign ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="quiet" size="icon" aria-label={`Manage ${lead.fullName}`}>
                    <MoreHorizontal aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {canUpdate ? (
                    <DropdownMenuItem onSelect={() => setDialog('edit')}>
                      <PencilLine aria-hidden="true" />
                      Edit details
                    </DropdownMenuItem>
                  ) : null}
                  {canAssign ? (
                    <DropdownMenuItem onSelect={() => setDialog('assign')}>
                      <UserCog aria-hidden="true" />
                      Change owner
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </>
        }
      />
      {lead.studentId ? (
        <div className="bg-primary-soft/60 mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3 text-[13px]">
          <span>This enquiry was converted. Work on it continues on the student record.</span>
          <Link
            to="/students/$studentId"
            params={{ studentId: lead.studentId }}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            Open the student
          </Link>
        </div>
      ) : null}
      <div className="grid gap-8 md:grid-cols-2">
        <div className="grid content-start gap-8">
          <Section title="Details">
            <DescriptionList items={detailsOf(lead)} />
          </Section>
          <RecordTasks subject={{ type: 'lead', id: lead.id }} role={role} />
        </div>
        <LeadNotes leadId={lead.id} canRecord={canUpdate} onRecord={() => setDialog('contact')} />
      </div>
      <RecordContactDialog
        leadId={lead.id}
        open={dialog === 'contact'}
        onOpenChange={(open) => setDialog(open ? 'contact' : null)}
      />
      {dialog === 'convert' ? (
        <ConvertLeadDialog lead={lead} role={role} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === 'assign' ? (
        <AssignLeadDialog lead={lead} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === 'edit' ? <EditLeadDialog lead={lead} onClose={() => setDialog(null)} /> : null}
    </Page>
  );
}

const NOT_RECORDED = 'Not recorded';

function detailsOf(lead: Lead) {
  return [
    { label: 'Phone', value: lead.phone },
    { label: 'Email', value: lead.email ?? NOT_RECORDED },
    {
      label: 'Level of study',
      value: lead.levelSought ? STUDY_LEVEL_LABELS[lead.levelSought] : NOT_RECORDED,
    },
    {
      label: 'Preferred intake',
      value: lead.preferredIntake ? formatIntake(lead.preferredIntake) : NOT_RECORDED,
    },
    {
      label: 'Destination',
      value: lead.destinationCountry ? DESTINATION_LABELS[lead.destinationCountry] : NOT_RECORDED,
    },
    { label: 'Campaign', value: lead.campaign ?? NOT_RECORDED },
    { label: 'Next action', value: lead.nextAction ?? 'None' },
    {
      label: 'Follow up on',
      value: lead.nextActionDueAt ? formatDate(lead.nextActionDueAt) : 'No date',
    },
    {
      label: 'First contact',
      value: lead.firstContactAt ? formatDateTime(lead.firstContactAt) : 'Not yet',
    },
    {
      label: 'Last contact',
      value: lead.lastContactAt ? formatDateTime(lead.lastContactAt) : 'Not yet',
    },
    { label: 'Enquired', value: formatDateTime(lead.createdAt) },
  ];
}

function LeadNotes({
  leadId,
  canRecord,
  onRecord,
}: {
  leadId: string;
  canRecord: boolean;
  onRecord: () => void;
}) {
  const notes = useInfiniteQuery(leadNotesQueryOptions(leadId));
  const rows = notes.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <Section
      title="Contacts and notes"
      description="Newest first. Notes are never edited."
      card={false}
    >
      {notes.isPending ? (
        <ListSkeleton rows={3} label="Loading notes" />
      ) : notes.isError ? (
        <ErrorState error={notes.error} onRetry={() => void notes.refetch()} />
      ) : rows.length === 0 ? (
        <NoRecordsState
          title="No contacts recorded"
          description="Each call, message or visit you record appears here, with what was said."
          action={
            canRecord ? (
              <Button variant="secondary" size="sm" onClick={onRecord}>
                Record contact
              </Button>
            ) : null
          }
        />
      ) : (
        <>
          <RecordList label="Contacts and notes">
            {rows.map((note) => (
              <RecordRow key={note.id} className="items-start">
                <NoteBody note={note} />
              </RecordRow>
            ))}
          </RecordList>
          <ShowMore {...notes} failedText="Could not load more notes. Try again." />
        </>
      )}
    </Section>
  );
}
