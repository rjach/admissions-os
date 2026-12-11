import { type AssignStudentBody, type Role, type Student } from '@aos/shared';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FormMessage,
  toast,
} from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { MemberPicker } from '@/components/pickers';
import { assignStudent } from '@/lib/students-actions';
import { useStudentRefresh } from './use-student-refresh';
import { failureSentence } from '@/lib/restricted-errors';

const COUNSELLOR_ROLES: readonly Role[] = ['owner', 'branch_manager', 'counsellor'];
const OFFICER_ROLES: readonly Role[] = ['owner', 'branch_manager', 'documentation_officer'];

/** Sends only the roles that changed, as the API expects. */
function changesOf(
  student: Student,
  counsellor: string | null,
  officer: string | null,
): AssignStudentBody {
  const changes: AssignStudentBody = {};
  if (counsellor !== (student.counsellor?.id ?? null)) changes.counsellorMemberId = counsellor;
  if (officer !== (student.documentationOfficer?.id ?? null))
    changes.documentationOfficerMemberId = officer;
  return changes;
}

/** A manager chooses who counsels the student and who prepares their file. */
export function AssignStudentDialog({
  student,
  onClose,
}: {
  student: Student;
  onClose: () => void;
}) {
  const refresh = useStudentRefresh(student.id);
  const [counsellor, setCounsellor] = useState(student.counsellor?.id ?? null);
  const [officer, setOfficer] = useState(student.documentationOfficer?.id ?? null);
  const changes = changesOf(student, counsellor, officer);
  const assign = useMutation({
    mutationFn: () => assignStudent(student.id, changes),
    onSuccess: async () => {
      toast.success('Assignment changed');
      await refresh();
      onClose();
    },
  });

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    assign.mutate();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !assign.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Who works with {student.fullName}</DialogTitle>
            <DialogDescription>
              Each person sees this student on their lists and their day.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Counsellor">
              <MemberPicker
                value={counsellor}
                onChange={setCounsellor}
                roles={COUNSELLOR_ROLES}
                noteMissingQualification
                placeholder="No counsellor"
                clearable
                {...(student.counsellor ? { selectedLabel: student.counsellor.name } : {})}
              />
            </Field>
            <Field label="Documentation officer">
              <MemberPicker
                value={officer}
                onChange={setOfficer}
                roles={OFFICER_ROLES}
                placeholder="No documentation officer"
                clearable
                {...(student.documentationOfficer
                  ? { selectedLabel: student.documentationOfficer.name }
                  : {})}
              />
            </Field>
          </div>
          {assign.isError ? (
            <FormMessage>
              {failureSentence(
                assign.error,
                'Could not change the assignment. The person may no longer be active. Try again.',
              )}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={assign.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              pending={assign.isPending}
              disabled={Object.keys(changes).length === 0}
            >
              {assign.isPending ? 'Saving' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
