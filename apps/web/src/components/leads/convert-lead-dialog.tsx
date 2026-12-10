import { can, type Lead, type Role } from '@aos/shared';
import { ConfirmDialog, Field, FormMessage, toast } from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { MemberPicker } from '@/components/pickers';
import { ApiError } from '@/lib/api-client';
import { homeKeys } from '@/lib/home-api';
import { convertLead } from '@/lib/leads-actions';
import { studentKeys } from '@/lib/students-api';
import { useLeadRefresh } from './use-lead-refresh';
import { failureSentence } from '@/lib/restricted-errors';

const COUNSELLOR_ROLES: readonly Role[] = ['owner', 'branch_manager', 'counsellor'];

function failureMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'Only an open enquiry can be converted. It may have changed meanwhile; close this and look again.';
  }
  if (error instanceof ApiError && error.code === 'not_found') {
    return 'The counsellor chosen is not active, or you do not work in this branch.';
  }
  return failureSentence(error, 'Could not convert the enquiry. Try again.');
}

/**
 * Turns an enquiry into a student, after confirming. The lead keeps its
 * history and links to the new student record, which then opens.
 */
export function ConvertLeadDialog({
  lead,
  role,
  onClose,
}: {
  lead: Lead;
  role: Role;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const refreshLead = useLeadRefresh(lead.id);
  const [counsellor, setCounsellor] = useState<string | null>(null);
  const convert = useMutation({
    mutationFn: () => convertLead(lead.id, counsellor),
    onSuccess: async (result) => {
      toast.success('Converted to a student');
      await Promise.all([
        refreshLead(),
        queryClient.invalidateQueries({ queryKey: studentKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: homeKeys.dashboard() }),
      ]);
      await navigate({ to: '/students/$studentId', params: { studentId: result.studentId } });
    },
  });
  const choosesCounsellor = can(role, 'student.assign');

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Convert ${lead.fullName} to a student?`}
      description="A student record is created from this enquiry. The enquiry is closed as converted and keeps its notes, which also show on the student’s timeline."
      confirmLabel="Convert to student"
      pendingLabel="Converting"
      pending={convert.isPending}
      onConfirm={() => convert.mutate()}
    >
      {choosesCounsellor ? (
        <Field label="Counsellor" aside="Optional" hint="Leave empty to keep the enquiry’s owner.">
          <MemberPicker
            value={counsellor}
            onChange={setCounsellor}
            roles={COUNSELLOR_ROLES}
            placeholder={lead.owner?.name ?? 'The enquiry’s owner'}
            clearable
          />
        </Field>
      ) : null}
      {convert.isError ? <FormMessage>{failureMessage(convert.error)}</FormMessage> : null}
    </ConfirmDialog>
  );
}
