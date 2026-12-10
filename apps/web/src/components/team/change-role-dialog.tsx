import { ASSIGNABLE_ROLES, type Member } from '@aos/shared';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormMessage,
  toast,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { RoleSelect, type AssignableRole } from '@/components/role-select';
import { ApiError } from '@/lib/api-client';
import { memberKeys } from '@/lib/members-api';
import { changeMemberRole } from '@/lib/members-actions';
import { ROLE_LABELS } from '@/lib/roles';
import { failureSentence } from '@/lib/restricted-errors';

function startingRole(member: Member): AssignableRole {
  return ASSIGNABLE_ROLES.find((role) => role === member.role) ?? 'counsellor';
}

/** The owner gives a member another role. The member is signed out and signs in again. */
export function ChangeRoleDialog({ member, onClose }: { member: Member; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [role, setRole] = useState<AssignableRole>(() => startingRole(member));
  const change = useMutation({
    mutationFn: () => changeMemberRole(member.id, role),
    onSuccess: async () => {
      toast.success(`${member.name} is now ${ROLE_LABELS[role].toLowerCase()}`, {
        description: 'They sign in again to continue.',
      });
      await queryClient.invalidateQueries({ queryKey: memberKeys.all() });
      onClose();
    },
  });

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    change.mutate();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !change.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Change role for {member.name}</DialogTitle>
            <DialogDescription>
              They are signed out on every device and sign in again with the new role.
            </DialogDescription>
          </DialogHeader>
          <RoleSelect value={role} onChange={setRole} />
          {change.isError ? (
            <FormMessage>
              {change.error instanceof ApiError && change.error.code === 'conflict'
                ? 'This role cannot be changed. You cannot change your own role or the role of a deactivated member.'
                : failureSentence(
                    change.error,
                    'Could not change the role. Check your connection and try again.',
                  )}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={change.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={change.isPending} disabled={role === member.role}>
              {change.isPending ? 'Saving' : 'Save role'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
