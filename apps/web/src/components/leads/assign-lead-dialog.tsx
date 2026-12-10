import { type Lead, type Role } from '@aos/shared';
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
} from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { MemberPicker } from '@/components/pickers';
import { assignLead } from '@/lib/leads-actions';
import { useLeadRefresh } from './use-lead-refresh';
import { failureSentence } from '@/lib/restricted-errors';

const LEAD_OWNER_ROLES: readonly Role[] = ['owner', 'branch_manager', 'counsellor'];

/** A manager gives an enquiry to a counsellor, or leaves it unassigned. */
export function AssignLeadDialog({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const refresh = useLeadRefresh(lead.id);
  const [owner, setOwner] = useState<string | null>(lead.owner?.id ?? null);
  const assign = useMutation({
    mutationFn: () => assignLead(lead.id, owner),
    onSuccess: async () => {
      toast.success(owner ? 'Owner changed' : 'Lead unassigned');
      await refresh();
      onClose();
    },
  });

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    assign.mutate();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !assign.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Change owner</DialogTitle>
            <DialogDescription>
              The owner follows up this enquiry and sees it on their day.
            </DialogDescription>
          </DialogHeader>
          <Field label="Owner" hint="Clear it to leave the enquiry unassigned.">
            <MemberPicker
              value={owner}
              onChange={setOwner}
              roles={LEAD_OWNER_ROLES}
              placeholder="Unassigned"
              clearable
              {...(lead.owner ? { selectedLabel: lead.owner.name } : {})}
            />
          </Field>
          {assign.isError ? (
            <FormMessage>
              {failureSentence(
                assign.error,
                'Could not change the owner. They may no longer be active. Try again.',
              )}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={assign.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              pending={assign.isPending}
              disabled={owner === (lead.owner?.id ?? null)}
            >
              {assign.isPending ? 'Saving' : 'Save owner'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
