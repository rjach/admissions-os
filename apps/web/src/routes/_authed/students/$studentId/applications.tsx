import { APPLICATION_OPEN_STUDENT_STAGES, can, type Role, type Student } from '@aos/shared';
import { Badge, Button, ListLoading, Section } from '@aos/ui';
import { useInfiniteQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { NewApplicationDialog } from '@/components/applications/application-dialogs';
import { useApplicationStageNames } from '@/components/applications/stage-names';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoAccessState, NoRecordsState } from '@/components/states';
import { APPLICATION_STAGE_TONES } from '@/lib/application-labels';
import { studentApplicationsQueryOptions } from '@/lib/applications-api';
import { formatIntake } from '@/lib/format';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { studentQueryOptions } from '@/lib/students-api';
import { pageHead } from '@/lib/page-title';

/** Applications: each application to a provider for this student, and the way to start one. */
export const Route = createFileRoute('/_authed/students/$studentId/applications')({
  head: () => pageHead('Applications', 'Student'),
  codeSplitGroupings: [['loader'], ['component']],
  // Started on hover and not waited for: the tab shows its own loading state meanwhile.
  loader: ({ context, params }) => {
    if (!can(context.session.role, 'application.read')) return;
    void context.queryClient
      .infiniteQuery(studentApplicationsQueryOptions(params.studentId))
      .catch(ignorePrefetchFailure);
  },
  component: StudentApplications,
});

function StudentApplications() {
  const { studentId } = Route.useParams();
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const { data: student } = useSuspenseQuery(studentQueryOptions(studentId));
  const [adding, setAdding] = useState(false);
  const canCreate = can(role, 'application.create');
  const open = APPLICATION_OPEN_STUDENT_STAGES.includes(student.stage);
  const add = canCreate && open ? () => setAdding(true) : undefined;

  if (!can(role, 'application.read')) return <NoAccessState />;
  return (
    <Section
      title="Applications"
      description={
        canCreate && !open
          ? 'A new application can be started when the student reaches the applications or enrolment stage.'
          : 'One application is one course at one provider for one intake.'
      }
      card={false}
      actions={
        add ? (
          <Button size="sm" onClick={add}>
            <Plus aria-hidden="true" />
            New application
          </Button>
        ) : null
      }
    >
      <ApplicationList student={student} role={role} onAdd={add} />
      {adding ? (
        <NewApplicationDialog
          student={{ id: student.id, fullName: student.fullName }}
          onClose={() => setAdding(false)}
        />
      ) : null}
    </Section>
  );
}

function ApplicationList({
  student,
  role,
  onAdd,
}: {
  student: Student;
  role: Role;
  onAdd: (() => void) | undefined;
}) {
  const applications = useInfiniteQuery(studentApplicationsQueryOptions(student.id));
  const stageNames = useApplicationStageNames();
  if (applications.isPending) return <ListLoading rows={2} label="Loading applications" />;
  if (applications.isError) {
    return <ErrorState error={applications.error} onRetry={() => void applications.refetch()} />;
  }
  const items = applications.data.pages.flatMap((page) => page.items);
  if (items.length === 0) {
    return (
      <NoRecordsState
        title="No applications yet"
        description={
          can(role, 'application.create')
            ? 'Start one when the student has chosen a course. The service agreement must be signed and the file approved first.'
            : 'Applications appear here when a counsellor starts one.'
        }
        action={
          onAdd ? (
            <Button size="sm" onClick={onAdd}>
              <Plus aria-hidden="true" />
              New application
            </Button>
          ) : undefined
        }
      />
    );
  }
  return (
    <>
      <RecordList label="Applications">
        {items.map((application) => (
          <RecordRow key={application.id} className="flex-wrap sm:flex-nowrap">
            <div className="min-w-0 flex-1">
              <Link
                to="/applications/$applicationId"
                params={{ applicationId: application.id }}
                className="block truncate text-sm font-medium hover:underline"
              >
                {application.provider.name}
              </Link>
              <p className="text-muted-foreground tabular truncate text-[13px]">
                {`${application.courseName} · ${formatIntake(application.intake)}`}
              </p>
            </div>
            <Badge tone={APPLICATION_STAGE_TONES[application.stage]} dot>
              {stageNames[application.stage]}
            </Badge>
          </RecordRow>
        ))}
      </RecordList>
      <ShowMore {...applications} failedText="Could not load more applications. Try again." />
    </>
  );
}
