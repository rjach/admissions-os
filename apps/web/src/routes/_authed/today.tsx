import { can, type LeadListItem, type StudentListItem } from '@aos/shared';
import { Badge, Button, buttonVariants, Crumb, Page, PageHeader, Section } from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { RecordList, RecordRow } from '@/components/record-list';
import { AllDoneState } from '@/components/states';
import { NewTaskDialog } from '@/components/tasks/new-task-dialog';
import { TaskRow } from '@/components/tasks/task-row';
import { describeDue } from '@/lib/format';
import { todayQueryOptions } from '@/lib/home-api';
import { STUDENT_STAGE_LABELS, STUDENT_STAGE_TONES } from '@/lib/labels';
import { pageHead } from '@/lib/page-title';

const crumbs = <Crumb current>Today</Crumb>;
const DUE_TONES = { overdue: 'danger', today: 'warning', later: 'neutral' } as const;

export const Route = createFileRoute('/_authed/today')({
  head: () => pageHead('Today'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    if (!can(context.session.role, 'today.read')) return;
    await context.queryClient.query(todayQueryOptions);
  },
  pendingComponent: () => <ListPageSkeleton crumbs={crumbs} label="Loading your day" />,
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: TodayScreen,
});

function TodayScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'today.read')) return <PageNoAccess crumbs={crumbs} />;
  return <TodayBody />;
}

/** "Showing 20 of 34", with a link to the full list, when a section is cut short. */
function MoreLink({
  shown,
  total,
  children,
}: {
  shown: number;
  total: number;
  children: ReactNode;
}) {
  if (total <= shown) return null;
  return (
    <p className="text-muted-foreground mt-2 flex items-center justify-between text-[13px]">
      <span className="tabular">{`Showing ${String(shown)} of ${String(total)}`}</span>
      {children}
    </p>
  );
}

function FollowUpRow({ lead, now }: { lead: LeadListItem; now: Date }) {
  const due = lead.nextActionDueAt ? describeDue(lead.nextActionDueAt, now) : null;
  return (
    <RecordRow>
      <div className="min-w-0 flex-1">
        <Link
          to="/leads/$leadId"
          params={{ leadId: lead.id }}
          className="block truncate text-sm font-medium hover:underline"
        >
          {lead.fullName}
        </Link>
        <p className="text-muted-foreground truncate text-[13px]">
          {lead.nextAction ?? 'Follow up'}
        </p>
      </div>
      {due ? (
        <Badge tone={DUE_TONES[due.tone]} className="tabular">
          {due.label}
        </Badge>
      ) : null}
    </RecordRow>
  );
}

function FileRow({ student }: { student: StudentListItem }) {
  return (
    <RecordRow>
      <div className="min-w-0 flex-1">
        <Link
          to="/students/$studentId"
          params={{ studentId: student.id }}
          className="block truncate text-sm font-medium hover:underline"
        >
          {student.fullName}
        </Link>
        <p className="text-muted-foreground truncate text-[13px]">
          {student.counsellor ? `Counsellor: ${student.counsellor.name}` : 'No counsellor yet'}
        </p>
      </div>
      <Badge tone={STUDENT_STAGE_TONES[student.stage]}>{STUDENT_STAGE_LABELS[student.stage]}</Badge>
    </RecordRow>
  );
}

const MORE_LINK = buttonVariants({ variant: 'link', size: 'sm' });

function TodayBody() {
  const { data: today } = useSuspenseQuery(todayQueryOptions);
  const [adding, setAdding] = useState(false);
  const now = new Date();
  const nothingDue = today.tasks.total + today.followUps.total + today.filesWaitingOnMe.total === 0;
  const newTask = (
    <Button onClick={() => setAdding(true)}>
      <Plus aria-hidden="true" />
      New task
    </Button>
  );

  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Today"
        description="Your open tasks, enquiries to follow up and files waiting on you, for the next seven days."
        actions={newTask}
        meta={
          <>
            <span className="tabular">{`Tasks: ${String(today.tasks.total)}`}</span>
            <span className="tabular">{`Follow-ups: ${String(today.followUps.total)}`}</span>
            <span className="tabular">{`Files: ${String(today.filesWaitingOnMe.total)}`}</span>
          </>
        }
      />
      {nothingDue ? (
        <AllDoneState
          title="Nothing due this week"
          description="Tasks, follow-ups and files that need you in the next seven days appear here."
        />
      ) : (
        <div className="grid gap-8">
          {today.tasks.items.length > 0 ? (
            <Section title="Tasks" description="Overdue first, then by due date." card={false}>
              <RecordList label="Tasks">
                {today.tasks.items.map((task) => (
                  <TaskRow key={task.id} task={task} now={now} />
                ))}
              </RecordList>
              <MoreLink shown={today.tasks.items.length} total={today.tasks.total}>
                <Link to="/tasks" className={MORE_LINK}>
                  All tasks
                </Link>
              </MoreLink>
            </Section>
          ) : null}
          {today.followUps.items.length > 0 ? (
            <Section
              title="Follow-ups"
              description="Enquiries whose next action is due."
              card={false}
            >
              <RecordList label="Follow-ups">
                {today.followUps.items.map((lead) => (
                  <FollowUpRow key={lead.id} lead={lead} now={now} />
                ))}
              </RecordList>
              <MoreLink shown={today.followUps.items.length} total={today.followUps.total}>
                <Link to="/leads" className={MORE_LINK}>
                  All leads
                </Link>
              </MoreLink>
            </Section>
          ) : null}
          {today.filesWaitingOnMe.items.length > 0 ? (
            <Section
              title="Files waiting on you"
              description="Students in the documents stage where you are the documentation officer."
              card={false}
            >
              <RecordList label="Files waiting on you">
                {today.filesWaitingOnMe.items.map((student) => (
                  <FileRow key={student.id} student={student} />
                ))}
              </RecordList>
              <MoreLink
                shown={today.filesWaitingOnMe.items.length}
                total={today.filesWaitingOnMe.total}
              >
                <Link to="/students" search={{ stage: 'documents' }} className={MORE_LINK}>
                  All files in documents
                </Link>
              </MoreLink>
            </Section>
          ) : null}
        </div>
      )}
      <NewTaskDialog open={adding} onOpenChange={setAdding} />
    </Page>
  );
}
