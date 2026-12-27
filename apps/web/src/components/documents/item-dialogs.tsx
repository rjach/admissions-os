import type { ChecklistItemView } from '@aos/shared';
import { ConfirmDialog, FormMessage, toast } from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { markItemNotApplicable, reopenItem } from '@/lib/documents-actions';
import { documentFailureMessage } from '@/lib/document-errors';
import { ReasonDialog } from './reason-dialog';

/** Marks a checklist item as not needed for this file, with the reason kept beside it. */
export function NotApplicableDialog({
  studentId,
  item,
  onClose,
  onChanged,
}: {
  studentId: string;
  item: ChecklistItemView;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const mark = useMutation({
    mutationFn: (reason: string) => markItemNotApplicable(studentId, item.id, reason),
    onSuccess: async () => {
      toast.success(`${item.nameEn} marked not applicable`);
      await onChanged();
      onClose();
    },
  });
  return (
    <ReasonDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Mark ${item.nameEn} not applicable?`}
      description="It no longer counts against the file. The reason is kept with the checklist, and you can ask for the document again later."
      label="Why it does not apply"
      placeholder="Why this document is not needed"
      hint="For example: the student has never worked, so there is no employment letter to give."
      confirmLabel="Mark not applicable"
      pendingLabel="Marking"
      pending={mark.isPending}
      failure={
        mark.isError
          ? documentFailureMessage(mark.error, 'Could not mark it not applicable. Try again.')
          : null
      }
      onConfirm={(reason) => mark.mutate(reason)}
    />
  );
}

/** Asks for an item marked not applicable again. */
export function ReopenDialog({
  studentId,
  item,
  onClose,
  onChanged,
}: {
  studentId: string;
  item: ChecklistItemView;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const reopen = useMutation({
    mutationFn: () => reopenItem(studentId, item.id),
    onSuccess: async () => {
      toast.success(`${item.nameEn} is asked for again`);
      await onChanged();
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Ask for ${item.nameEn} again?`}
      description="It goes back on the checklist as missing, and the file cannot be approved until it is uploaded and approved or marked not applicable again."
      confirmLabel="Ask for it again"
      pendingLabel="Asking"
      pending={reopen.isPending}
      onConfirm={() => reopen.mutate()}
    >
      {reopen.isError ? (
        <FormMessage>
          {documentFailureMessage(reopen.error, 'Could not ask for it again. Try again.')}
        </FormMessage>
      ) : null}
    </ConfirmDialog>
  );
}
