import { can, type Student } from '@aos/shared';
import { buttonVariants, DescriptionList, Section } from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { AgreementGlance } from '@/components/agreements/agreement-glance';
import { AddNoteForm } from '@/components/notes/add-note-form';
import { useBranchNames } from '@/components/pickers';
import { RecordTasks } from '@/components/tasks/record-tasks';
import { formatDate, formatIntake } from '@/lib/format';
import { DESTINATION_LABELS, STUDY_LEVEL_LABELS } from '@/lib/labels';
import { studentQueryOptions } from '@/lib/students-api';
import { pageHead } from '@/lib/page-title';

/** Overview: who works with the student, what they aim for, open tasks and a note. */
export const Route = createFileRoute('/_authed/students/$studentId/')({
  head: () => pageHead('Overview', 'Student'),
  component: StudentOverview,
});

const NOT_SET = 'Not set';

function glanceOf(student: Student, branchName: string) {
  return [
    { label: 'Counsellor', value: student.counsellor?.name ?? 'No counsellor' },
    { label: 'Documentation officer', value: student.documentationOfficer?.name ?? 'Not assigned' },
    { label: 'Branch', value: branchName },
    {
      label: 'Destination',
      value: student.destinationCountry ? DESTINATION_LABELS[student.destinationCountry] : NOT_SET,
    },
    {
      label: 'Level of study',
      value: student.levelSought ? STUDY_LEVEL_LABELS[student.levelSought] : NOT_SET,
    },
    { label: 'Intake', value: student.intake ? formatIntake(student.intake) : NOT_SET },
    { label: 'Added', value: formatDate(student.createdAt) },
    {
      label: 'Came from',
      value: student.leadId ? (
        <Link
          to="/leads/$leadId"
          params={{ leadId: student.leadId }}
          className="text-primary-ink hover:underline"
        >
          The enquiry
        </Link>
      ) : (
        'Added directly'
      ),
    },
  ];
}

function StudentOverview() {
  const { studentId } = Route.useParams();
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const { data: student } = useSuspenseQuery(studentQueryOptions(studentId));
  const branchName = useBranchNames();
  return (
    <div className="grid gap-8 md:grid-cols-2">
      <div className="grid content-start gap-8">
        <Section title="At a glance">
          <DescriptionList items={glanceOf(student, branchName(student.branchId))} />
        </Section>
        {can(role, 'agreement.read') ? <AgreementGlance studentId={student.id} /> : null}
      </div>
      <div className="grid content-start gap-8">
        <RecordTasks subject={{ type: 'student', id: student.id }} role={role} />
        {can(role, 'note.create') ? (
          <Section
            title="Add a note"
            description="Notes and advice appear on the timeline."
            card={false}
            actions={
              <Link
                to="/students/$studentId/timeline"
                params={{ studentId }}
                className={buttonVariants({ variant: 'link', size: 'sm' })}
              >
                Open the timeline
              </Link>
            }
          >
            <AddNoteForm studentId={student.id} />
          </Section>
        ) : null}
      </div>
    </div>
  );
}
