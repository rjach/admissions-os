import { can, type Role, type Student, type StudentStage } from '@aos/shared';
import {
  Badge,
  Button,
  buttonVariants,
  Crumb,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ListSkeleton,
  Page,
  PageHeader,
  Skeleton,
  TabBar,
  TabBarItem,
} from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link, Outlet } from '@tanstack/react-router';
import { MoreHorizontal, PencilLine, UserCog } from 'lucide-react';
import { useState } from 'react';
import { HeaderSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { useBranchNames } from '@/components/pickers';
import { StageMenu } from '@/components/stage-menu';
import { RecordNotFoundState } from '@/components/states';
import { AssignStudentDialog } from '@/components/students/assign-student-dialog';
import { EditProfileDialog } from '@/components/students/edit-profile-dialog';
import { explainGateRefusal } from '@/components/students/gate-refusal';
import { useStudentRefresh } from '@/components/students/use-student-refresh';
import { ApiError } from '@/lib/api-client';
import { formatIntake } from '@/lib/format';
import { STUDENT_STAGE_LABELS, STUDENT_STAGE_TONES } from '@/lib/labels';
import { branchPickerQueryOptions } from '@/lib/organisation-api';
import { studentQueryOptions } from '@/lib/students-api';
import { changeStudentStage } from '@/lib/students-actions';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { pageHead } from '@/lib/page-title';

const studentsCrumb = (
  <Crumb>
    <Link to="/students">Students</Link>
  </Crumb>
);
const loadingCrumbs = (
  <>
    {studentsCrumb}
    <Crumb current>Student</Crumb>
  </>
);

/** The tabs of `/students/[id]` from docs/02-product-map.md, in that order, plus Portal. */
const TABS = [
  { to: '/students/$studentId', label: 'Overview', exact: true },
  { to: '/students/$studentId/profile', label: 'Profile' },
  { to: '/students/$studentId/documents', label: 'Documents' },
  { to: '/students/$studentId/applications', label: 'Applications' },
  { to: '/students/$studentId/visa', label: 'Visa' },
  { to: '/students/$studentId/money', label: 'Money' },
  { to: '/students/$studentId/messages', label: 'Messages' },
  // Not in the product map's list: portal access, consent and data requests (area 8).
  { to: '/students/$studentId/portal', label: 'Portal' },
  { to: '/students/$studentId/timeline', label: 'Timeline' },
] as const;

/** Moves that end active work on a student ask first. */
const CONFIRM_STAGES: Partial<Record<StudentStage, string>> = {
  withdrawn:
    'The student is no longer worked on and leaves active lists. Only a manager can reopen them.',
  completed: 'The student’s file is closed as completed. This cannot be undone here.',
};

export const Route = createFileRoute('/_authed/students/$studentId')({
  head: () => pageHead('Student'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'student.read')) return;
    void context.queryClient.query(branchPickerQueryOptions).catch(ignorePrefetchFailure);
    await context.queryClient.query(studentQueryOptions(params.studentId));
  },
  pendingComponent: StudentSkeleton,
  errorComponent: StudentError,
  component: StudentLayout,
});

function StudentSkeleton() {
  return (
    <Page crumbs={loadingCrumbs}>
      <HeaderSkeleton />
      <div className="mb-6 flex gap-5 border-b pb-3" aria-hidden="true">
        {TABS.map((tab) => (
          <Skeleton key={tab.to} className="h-4 w-16" />
        ))}
      </div>
      <ListSkeleton rows={4} label="Loading the student" />
    </Page>
  );
}

function StudentError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'not_found') {
    return (
      <Page crumbs={loadingCrumbs}>
        <RecordNotFoundState
          title="This student is not available"
          description="They do not exist, or they are not one of the students you work with."
          action={
            <Link to="/students" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              Back to students
            </Link>
          }
        />
      </Page>
    );
  }
  return <PageError crumbs={loadingCrumbs} error={error} />;
}

function StudentLayout() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'student.read')) return <PageNoAccess crumbs={loadingCrumbs} />;
  return <StudentFrame role={role} />;
}

function StudentFrame({ role }: { role: Role }) {
  const { studentId } = Route.useParams();
  const { data: student } = useSuspenseQuery(studentQueryOptions(studentId));
  const branchName = useBranchNames();
  const refresh = useStudentRefresh(studentId);
  const [dialog, setDialog] = useState<'assign' | 'edit' | null>(null);

  return (
    <Page
      crumbs={
        <>
          {studentsCrumb}
          <Crumb current>{student.fullName}</Crumb>
        </>
      }
    >
      <PageHeader
        title={student.fullName}
        meta={<StudentMeta student={student} branchName={branchName(student.branchId)} />}
        actions={
          <>
            {can(role, 'student.stage_change') ? (
              <StageMenu<StudentStage>
                nextStages={student.nextStages}
                labels={STUDENT_STAGE_LABELS}
                change={(stage) => changeStudentStage(student.id, stage)}
                onChanged={refresh}
                confirm={CONFIRM_STAGES}
                explainRefusal={(error) => explainGateRefusal(student.id, error)}
              />
            ) : null}
            <ManageMenu student={student} role={role} onChoose={setDialog} />
          </>
        }
      />
      <TabBar label="Student record">
        {TABS.map((tab) => (
          <TabBarItem key={tab.to}>
            <Link
              to={tab.to}
              params={{ studentId }}
              activeOptions={{ exact: 'exact' in tab }}
              activeProps={{ 'aria-current': 'page' }}
            >
              {tab.label}
            </Link>
          </TabBarItem>
        ))}
      </TabBar>
      <Outlet />
      {dialog === 'assign' ? (
        <AssignStudentDialog student={student} onClose={() => setDialog(null)} />
      ) : null}
      {dialog === 'edit' ? (
        <EditProfileDialog student={student} role={role} onClose={() => setDialog(null)} />
      ) : null}
    </Page>
  );
}

function StudentMeta({ student, branchName }: { student: Student; branchName: string }) {
  return (
    <>
      <Badge tone={STUDENT_STAGE_TONES[student.stage]} dot>
        {STUDENT_STAGE_LABELS[student.stage]}
      </Badge>
      <span>{student.counsellor ? `Counsellor: ${student.counsellor.name}` : 'No counsellor'}</span>
      <span>{branchName}</span>
      {student.intake ? <span>{`Intake: ${formatIntake(student.intake)}`}</span> : null}
    </>
  );
}

function ManageMenu({
  student,
  role,
  onChoose,
}: {
  student: Student;
  role: Role;
  onChoose: (dialog: 'assign' | 'edit') => void;
}) {
  const canEdit = can(role, 'student.update');
  const canAssign = can(role, 'student.assign');
  if (!canEdit && !canAssign) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="quiet" size="icon" aria-label={`Manage ${student.fullName}`}>
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {canEdit ? (
          <DropdownMenuItem onSelect={() => onChoose('edit')}>
            <PencilLine aria-hidden="true" />
            Edit profile
          </DropdownMenuItem>
        ) : null}
        {canAssign ? (
          <DropdownMenuItem onSelect={() => onChoose('assign')}>
            <UserCog aria-hidden="true" />
            Change who works with them
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
