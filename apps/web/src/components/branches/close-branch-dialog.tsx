import { type Branch } from '@aos/shared';
import { ConfirmDialog, FormMessage, toast } from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/lib/api-client';
import { branchKeys } from '@/lib/organisation-api';
import { closeBranch } from '@/lib/organisation-actions';
import { failureSentence } from '@/lib/restricted-errors';

function failureMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'This branch still has active students, open leads or staff. Move them to another branch first.';
  }
  return failureSentence(error, 'Could not close the branch. Try again.');
}

/** Closes a branch after confirming. Branches are never deleted: records keep pointing at them. */
export function CloseBranchDialog({ branch, onClose }: { branch: Branch; onClose: () => void }) {
  const queryClient = useQueryClient();
  const close = useMutation({
    mutationFn: () => closeBranch(branch.id),
    onSuccess: async () => {
      toast.success(`${branch.name} is closed`);
      await queryClient.invalidateQueries({ queryKey: branchKeys.all() });
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Close ${branch.name}?`}
      description="No new enquiries or students can be added to it. Its records stay, and it cannot be reopened here."
      confirmLabel="Close branch"
      pendingLabel="Closing"
      tone="destructive"
      pending={close.isPending}
      onConfirm={() => close.mutate()}
    >
      {close.isError ? <FormMessage>{failureMessage(close.error)}</FormMessage> : null}
    </ConfirmDialog>
  );
}
