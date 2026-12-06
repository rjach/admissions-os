import { type Member } from '@aos/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { FormMessage } from '@/components/text-field';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { deactivateMember, memberKeys } from '@/lib/members-api';

/** The owner ends a member's access, after confirming what that does. */
export function DeactivateMemberDialog({ member }: { member: Member }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const deactivate = useMutation({
    mutationFn: () => deactivateMember(member.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: memberKeys.all() });
      setOpen(false);
    },
  });

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) deactivate.reset();
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Deactivate ${member.name}`}>
          Deactivate
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Deactivate {member.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            They are signed out at once and can no longer sign in to this organisation. Their work
            stays in the records.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {deactivate.isError ? (
          <FormMessage>Could not deactivate this member. Try again.</FormMessage>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          {/* A plain button, not the dialog's action: the dialog must stay open if this fails. */}
          <Button
            variant="destructive"
            onClick={() => deactivate.mutate()}
            disabled={deactivate.isPending}
          >
            {deactivate.isPending ? 'Deactivating' : 'Deactivate'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
