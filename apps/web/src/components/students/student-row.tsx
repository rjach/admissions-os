import { type StudentListItem } from '@aos/shared';
import { Badge } from '@aos/ui';
import { Link } from '@tanstack/react-router';
import { RecordRow } from '@/components/record-list';
import { formatIntake } from '@/lib/format';
import { STUDENT_STAGE_LABELS, STUDENT_STAGE_TONES } from '@/lib/labels';

/** One student in a list: who, who counsels them, where, and when they aim to start. */
export function StudentRow({
  student,
  branchName,
}: {
  student: StudentListItem;
  branchName: string;
}) {
  const details = [
    student.counsellor?.name ?? 'No counsellor',
    branchName,
    student.intake ? formatIntake(student.intake) : null,
  ].filter(Boolean);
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
        <p className="text-muted-foreground truncate text-[13px]">{details.join(' · ')}</p>
      </div>
      <Badge tone={STUDENT_STAGE_TONES[student.stage]} dot>
        {STUDENT_STAGE_LABELS[student.stage]}
      </Badge>
    </RecordRow>
  );
}
