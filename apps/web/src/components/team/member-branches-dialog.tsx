import { type Member } from '@aos/shared';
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
import { memberKeys } from '@/lib/members-api';
import { setMemberBranches } from '@/lib/members-actions';
import { BranchCheckboxes } from './branch-checkboxes';
import { failureSentence } from '@/lib/restricted-errors';

const sameSet = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((id) => right.includes(id));

/** The owner chooses which offices a member works in. */
export function MemberBranchesDialog({ member, onClose }: { member: Member; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [branchIds, setBranchIds] = useState<string[]>(member.branchIds);
  const save = useMutation({
    mutationFn: () => setMemberBranches(member.id, branchIds),
    onSuccess: async () => {
      toast.success(`Branches changed for ${member.name}`);
      await queryClient.invalidateQueries({ queryKey: memberKeys.all() });
      onClose();
    },
  });

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Branches for {member.name}</DialogTitle>
            <DialogDescription>
              They see the enquiries and students of these branches, as their role allows.
            </DialogDescription>
          </DialogHeader>
          <BranchCheckboxes value={branchIds} onChange={setBranchIds} />
          {save.isError ? (
            <FormMessage>
              {failureSentence(save.error, 'Could not change the branches. Try again.')}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              pending={save.isPending}
              disabled={sameSet(branchIds, member.branchIds)}
            >
              {save.isPending ? 'Saving' : 'Save branches'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
