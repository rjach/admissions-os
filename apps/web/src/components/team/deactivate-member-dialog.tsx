import { type Member } from '@aos/shared';
import { ConfirmDialog, FormMessage, toast } from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { deactivateMember, memberKeys } from '@/lib/members-api';

/** The owner ends a member's access, after confirming what that does. */
export function DeactivateMemberDialog({
  member,
  onClose,
}: {
  member: Member;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const deactivate = useMutation({
    mutationFn: () => deactivateMember(member.id),
    onSuccess: async () => {
      toast.success(`${member.name} is deactivated`);
      await queryClient.invalidateQueries({ queryKey: memberKeys.all() });
      onClose();
    },
  });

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
      {deactivate.isError ? (
        <FormMessage>Could not deactivate this member. Try again.</FormMessage>
      ) : null}
    </ConfirmDialog>
  );
}
