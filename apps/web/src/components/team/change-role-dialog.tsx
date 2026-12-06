import { ASSIGNABLE_ROLES, type Member } from '@aos/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { RoleSelect, type AssignableRole } from '@/components/role-select';
import { FormMessage } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { ApiError } from '@/lib/api-client';
import { changeMemberRole, memberKeys } from '@/lib/members-api';

function startingRole(member: Member): AssignableRole {
  return ASSIGNABLE_ROLES.find((role) => role === member.role) ?? 'counsellor';
}

/** The owner gives a member another role. The member is signed out and signs in again. */
export function ChangeRoleDialog({ member }: { member: Member }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<AssignableRole>(() => startingRole(member));
  const change = useMutation({
    mutationFn: () => changeMemberRole(member.id, role),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: memberKeys.all() });
      setOpen(false);
    },
  });

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) {
      setRole(startingRole(member));
      change.reset();
    }
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    change.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Change role for ${member.name}`}>
          Change role
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form noValidate onSubmit={handleSubmit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Change role for {member.name}</DialogTitle>
            <DialogDescription>
              They are signed out on every device and sign in again with the new role.
            </DialogDescription>
          </DialogHeader>
          {change.isError ? (
            <FormMessage>
              {change.error instanceof ApiError && change.error.code === 'conflict'
                ? 'This role cannot be changed. You cannot change your own role or the role of a deactivated member.'
                : 'Could not change the role. Check your connection and try again.'}
            </FormMessage>
          ) : null}
          <RoleSelect id={`role-${member.id}`} value={role} onChange={setRole} />
          <DialogFooter>
            <Button type="submit" disabled={change.isPending || role === member.role}>
              {change.isPending ? 'Saving' : 'Save role'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
