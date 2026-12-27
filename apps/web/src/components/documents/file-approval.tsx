import { can, type Checklist, type Role } from '@aos/shared';
import { Button, ConfirmDialog, FormMessage, toast } from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { BadgeCheck, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { approveFile, revokeFileApproval } from '@/lib/documents-actions';
import { documentFailureMessage } from '@/lib/document-errors';
import { formatDate } from '@/lib/format';
import { ReasonDialog } from './reason-dialog';

type ChecklistContent = NonNullable<Checklist['checklist']>;

/**
 * The gate at the end of the documents step: a named person approves the
 * whole file as complete and consistent (docs/03-workflows.md, step 4). It
 * asks first, because the approval carries the person's name and lets the
 * student move on to applications.
 */
export function FileApproval({
  studentId,
  studentName,
  checklist,
  role,
  onChanged,
}: {
  studentId: string;
  studentName: string;
  checklist: ChecklistContent | null;
  role: Role;
  onChanged: () => Promise<unknown>;
}) {
  const [dialog, setDialog] = useState<'approve' | 'revoke' | null>(null);
  const close = () => setDialog(null);
  const approve = useMutation({
    mutationFn: () => approveFile(studentId),
    onSuccess: async () => {
      toast.success('File approved');
      await onChanged();
      close();
    },
  });
  const revoke = useMutation({
    mutationFn: (reason: string) => revokeFileApproval(studentId, reason),
    onSuccess: async () => {
      toast.success('File approval withdrawn');
      await onChanged();
      close();
    },
  });

  if (!can(role, 'file.approve')) return null;
  const approval = checklist?.fileApproval ?? null;
  const ready = checklist?.fileReviewState === 'ready_for_approval';

  return (
    <div className="grid justify-items-start gap-1.5 sm:justify-items-end">
      {approval ? (
        <Button variant="secondary" onClick={() => setDialog('revoke')}>
          <Undo2 aria-hidden="true" />
          Withdraw approval
        </Button>
      ) : (
        <Button onClick={() => setDialog('approve')} disabled={!ready}>
          <BadgeCheck aria-hidden="true" />
          Approve the file
        </Button>
      )}
      <p className="text-muted-foreground text-xs sm:text-right">
        {approval
          ? `Approved by ${approval.approvedBy?.name ?? 'a former colleague'} on ${formatDate(approval.approvedAt)}`
          : ready
            ? 'Every document is settled.'
            : 'Possible once every document is approved or not applicable.'}
      </p>
      <ConfirmDialog
        open={dialog === 'approve'}
        onOpenChange={(open) => {
          if (!open) {
            approve.reset();
            close();
          }
        }}
        title={`Approve the file of ${studentName}?`}
        description="You confirm, under your name, that every document is approved or not applicable and the file is consistent. The student can then move on to applications. A new upload, a returned document or a rebuilt checklist withdraws the approval."
        confirmLabel="Approve the file"
        pendingLabel="Approving"
        pending={approve.isPending}
        onConfirm={() => approve.mutate()}
      >
        {approve.isError ? (
          <FormMessage>
            {documentFailureMessage(approve.error, 'Could not approve the file. Try again.')}
          </FormMessage>
        ) : null}
      </ConfirmDialog>
      <ReasonDialog
        open={dialog === 'revoke'}
        onOpenChange={(open) => {
          if (!open) {
            revoke.reset();
            close();
          }
        }}
        title="Withdraw the file approval?"
        description="The file goes back to review. A move to a stage that needs file approval is refused until someone approves it again."
        label="Why the approval is withdrawn"
        placeholder="What changed since the approval"
        hint="For example: the bank statement is older than the provider accepts."
        confirmLabel="Withdraw approval"
        pendingLabel="Withdrawing"
        tone="destructive"
        pending={revoke.isPending}
        failure={
          revoke.isError
            ? documentFailureMessage(revoke.error, 'Could not withdraw the approval. Try again.')
            : null
        }
        onConfirm={(reason) => revoke.mutate(reason)}
      />
    </div>
  );
}
