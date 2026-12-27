import { can, type Role, type Student } from '@aos/shared';
import { Button, DescriptionList, Section } from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { PencilLine } from 'lucide-react';
import { useState } from 'react';
import { useBranchNames } from '@/components/pickers';
import { EditProfileDialog } from '@/components/students/edit-profile-dialog';
import { SensitiveValue } from '@/components/students/sensitive-field';
import { StudentProfileLists } from '@/components/portal/student-profile-lists';
import { formatIntake } from '@/lib/format';
import { DESTINATION_LABELS, LANGUAGE_LABELS, STUDY_LEVEL_LABELS } from '@/lib/labels';
import { studentPortalProfileQueryOptions } from '@/lib/portal-api';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { studentQueryOptions } from '@/lib/students-api';
import { pageHead } from '@/lib/page-title';

/** Profile: contact, plans and identity. Identity is masked until someone asks to see it. */
export const Route = createFileRoute('/_authed/students/$studentId/profile')({
  head: () => pageHead('Profile', 'Student'),
  codeSplitGroupings: [['loader'], ['component']],
  loader: ({ context, params }) => {
    // Not waited for: the student's own lists are a region with their own loading state.
    void context.queryClient
      .query(studentPortalProfileQueryOptions(params.studentId))
      .catch(ignorePrefetchFailure);
  },
  component: StudentProfile,
});

const NOT_SET = 'Not set';

function contactOf(student: Student) {
  return [
    { label: 'Full name', value: student.fullName },
    { label: 'Phone', value: student.phone },
    { label: 'Email', value: student.email ?? NOT_SET },
    { label: 'Language for messages', value: LANGUAGE_LABELS[student.preferredLanguage] },
  ];
}

function plansOf(student: Student, branchName: string) {
  return [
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
  ];
}

function identityOf(student: Student, role: Role) {
  const canReveal = can(role, 'student.reveal_sensitive');
  return [
    {
      label: 'Date of birth (AD)',
      value: (
        <SensitiveValue
          studentId={student.id}
          field="dateOfBirth"
          label="date of birth"
          isSet={student.sensitive.dateOfBirth.isSet}
          canReveal={canReveal}
        />
      ),
    },
    {
      label: 'Passport number',
      value: (
        <SensitiveValue
          studentId={student.id}
          field="passportNumber"
          label="passport number"
          isSet={student.sensitive.passportNumber.isSet}
          canReveal={canReveal}
        />
      ),
    },
  ];
}

function StudentProfile() {
  const { studentId } = Route.useParams();
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const { data: student } = useSuspenseQuery(studentQueryOptions(studentId));
  const branchName = useBranchNames();
  const [editing, setEditing] = useState(false);
  const canEdit = can(role, 'student.update');
  return (
    <div className="grid gap-8">
      <Section
        title="Contact"
        actions={
          canEdit ? (
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
              <PencilLine aria-hidden="true" />
              Edit profile
            </Button>
          ) : null
        }
      >
        <DescriptionList items={contactOf(student)} />
      </Section>
      <Section title="Study plans">
        <DescriptionList items={plansOf(student, branchName(student.branchId))} />
      </Section>
      <Section
        title="Identity"
        description="Masked. Showing a value is recorded on the timeline, and it hides again after a minute."
      >
        <DescriptionList items={identityOf(student, role)} />
      </Section>
      <StudentProfileLists
        studentId={student.id}
        canReveal={can(role, 'student.reveal_sensitive')}
      />
      {editing ? (
        <EditProfileDialog student={student} role={role} onClose={() => setEditing(false)} />
      ) : null}
    </div>
  );
}
