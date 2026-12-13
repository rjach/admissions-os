import { type Branch, type UpdateBranchBody } from '@aos/shared';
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
  Input,
  Textarea,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { ApiError } from '@/lib/api-client';
import { branchKeys } from '@/lib/organisation-api';
import { createBranch, updateBranch } from '@/lib/organisation-actions';
import { failureSentence } from '@/lib/restricted-errors';

function failureMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'conflict')
    return 'Another branch already has this name.';
  return failureSentence(error, 'Could not save the branch. Try again.');
}

/** Adds a branch, or renames one and changes its address. */
export function BranchDialog({ branch, onClose }: { branch: Branch | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(branch?.name ?? '');
  const [address, setAddress] = useState(branch?.address ?? '');
  const [nameError, setNameError] = useLiveErrors<string | undefined>(undefined, nameErrorNow, [
    name,
  ]);
  const save = useMutation({
    mutationFn: () => {
      if (!branch) {
        return createBranch({
          name: name.trim(),
          ...(address.trim() ? { address: address.trim() } : {}),
        });
      }
      const changes: UpdateBranchBody = {};
      if (name.trim() !== branch.name) changes.name = name.trim();
      if (address.trim() !== (branch.address ?? '')) changes.address = address.trim() || null;
      return updateBranch(branch.id, changes);
    },
    onSuccess: async () => {
      toast.success(branch ? 'Branch saved' : 'Branch added');
      await queryClient.invalidateQueries({ queryKey: branchKeys.all() });
      onClose();
    },
  });
  const unchanged =
    branch !== null && name.trim() === branch.name && address.trim() === (branch.address ?? '');

  /** The check on what is on screen now. */
  function nameErrorNow(): string | undefined {
    if (!name.trim()) return 'Name the branch, for example by its town.';
    return undefined;
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = nameErrorNow();
    setNameError(next);
    if (next) return;
    save.mutate();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{branch ? `Edit ${branch.name}` : 'Add a branch'}</DialogTitle>
            <DialogDescription>An office where your team works with students.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Name" error={nameError}>
              <Input
                placeholder="For example: Pokhara branch"
                autoComplete="off"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Field label="Address" aside="Optional">
              <Textarea
                placeholder="Street, area and city"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
              />
            </Field>
          </div>
          {save.isError ? <FormMessage>{failureMessage(save.error)}</FormMessage> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={save.isPending} disabled={unchanged}>
              {save.isPending ? 'Saving' : branch ? 'Save branch' : 'Add branch'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
