import { type Member } from '@aos/shared';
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
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { MemberPicker } from '@/components/pickers';
import { leadKeys } from '@/lib/leads-api';
import { memberKeys } from '@/lib/members-api';
import { reassignMemberWork } from '@/lib/members-actions';
import { studentKeys } from '@/lib/students-api';
import { taskKeys } from '@/lib/tasks-api';
import { movedSummary, reassignFailure } from './reassign-work';

/**
 * Moves everything a member is working on to a colleague in one step: their
 * students, open leads, open tasks and assigned WhatsApp conversations. Used when someone leaves.
 */
export function ReassignWorkDialog({ member, onClose }: { member: Member; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [toMemberId, setToMemberId] = useState<string | null>(null);
  const [pickError, setPickError] = useLiveErrors<string | undefined>(undefined, pickErrorNow, [
    toMemberId,
  ]);
  const reassign = useMutation({
    mutationFn: (target: string) => reassignMemberWork(member.id, target),
    onSuccess: async (result) => {
      toast.success(`Work moved from ${member.name}`, { description: movedSummary(result) });
      await Promise.all(
        [memberKeys.all(), studentKeys.all(), leadKeys.all(), taskKeys.all()].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      onClose();
    },
  });

  /** The check on what is on screen now. */
  function pickErrorNow(): string | undefined {
    if (!toMemberId) return 'Choose who takes the work.';
    return undefined;
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = pickErrorNow();
    setPickError(next);
    if (next || !toMemberId) return;
    reassign.mutate(toMemberId);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !reassign.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Reassign work from {member.name}</DialogTitle>
            <DialogDescription>
              Their students, open leads, open tasks and assigned WhatsApp conversations move to the
              person you choose. Each move is recorded on the record it changes.
            </DialogDescription>
          </DialogHeader>
          <Field label="Give the work to" error={pickError}>
            <MemberPicker value={toMemberId} onChange={setToMemberId} excludeId={member.id} />
          </Field>
          {reassign.isError ? <FormMessage>{reassignFailure(reassign.error)}</FormMessage> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={reassign.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={reassign.isPending}>
              {reassign.isPending ? 'Moving work' : 'Move work'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
