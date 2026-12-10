import { type Member } from '@aos/shared';
import { ConfirmDialog, Field, FormMessage, toast } from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { MemberPicker } from '@/components/pickers';
import { leadKeys } from '@/lib/leads-api';
import { memberKeys } from '@/lib/members-api';
import { deactivateMember, reassignMemberWork } from '@/lib/members-actions';
import { studentKeys } from '@/lib/students-api';
import { taskKeys } from '@/lib/tasks-api';
import { movedSummary, reassignFailure } from './reassign-work';
import { failureSentence } from '@/lib/restricted-errors';

type Step = 'reassign' | 'deactivate';

class StepFailed extends Error {
  constructor(
    readonly step: Step,
    readonly reason: unknown,
  ) {
    super(`The ${step} step failed`);
  }
}

/**
 * The owner ends a member's access, after confirming what that does. Their
 * work can move to a colleague in the same step, so no student is left
 * without a counsellor (docs/03-workflows.md, step 13). The work moves first:
 * if that fails, the member stays active and nothing has changed.
 */
export function DeactivateMemberDialog({
  member,
  onClose,
}: {
  member: Member;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [toMemberId, setToMemberId] = useState<string | null>(null);
  const deactivate = useMutation({
    mutationFn: async () => {
      const moved = toMemberId
        ? await reassignMemberWork(member.id, toMemberId).catch((error: unknown) => {
            throw new StepFailed('reassign', error);
          })
        : null;
      await deactivateMember(member.id).catch((error: unknown) => {
        throw new StepFailed('deactivate', error);
      });
      return moved;
    },
    onSuccess: (moved) => {
      toast.success(`${member.name} is deactivated`, {
        ...(moved ? { description: movedSummary(moved) } : {}),
      });
      onClose();
    },
    onSettled: () =>
      Promise.all(
        [memberKeys.all(), studentKeys.all(), leadKeys.all(), taskKeys.all()].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      ),
  });
  const failure = deactivate.error instanceof StepFailed ? deactivate.error : null;

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Deactivate ${member.name}?`}
      description="They are signed out at once and can no longer sign in to this organisation. Their work stays in the records."
      confirmLabel="Deactivate"
      pendingLabel="Deactivating"
      tone="destructive"
      pending={deactivate.isPending}
      onConfirm={() => deactivate.mutate()}
    >
      <Field
        label="Give their work to"
        aside="Optional"
        hint="Their students, open leads, open tasks and assigned WhatsApp conversations move to this person. You can also do this later from the team list."
      >
        <MemberPicker
          value={toMemberId}
          onChange={setToMemberId}
          excludeId={member.id}
          placeholder="Keep their work where it is"
          clearable
        />
      </Field>
      {failure?.step === 'reassign' ? (
        <FormMessage>{`${reassignFailure(failure.reason)} ${member.name} is still active.`}</FormMessage>
      ) : null}
      {failure?.step === 'deactivate' ? (
        <FormMessage>
          {failureSentence(
            failure.reason,
            toMemberId
              ? 'Their work was moved, but they could not be deactivated. Try again.'
              : 'Could not deactivate this member. Try again.',
          )}
        </FormMessage>
      ) : null}
    </ConfirmDialog>
  );
}
