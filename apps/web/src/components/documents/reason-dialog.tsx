import { ReviewReasonSchema } from '@aos/shared';
import { ConfirmDialog, Field, FormMessage, Textarea, useLiveErrors } from '@aos/ui';
import { useState } from 'react';

/**
 * Asks for a reason before an action that needs one: returning a document,
 * marking an item not applicable, withdrawing a file approval. The reason is
 * kept with the decision, and a returned document's reason is read by the
 * student, so the hint says how to write it.
 */
export function ReasonDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  hint,
  placeholder,
  confirmLabel,
  pendingLabel,
  tone = 'default',
  pending,
  failure,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  label: string;
  hint: string;
  /** A short prompt shown in the empty field (ui-craft, Controls). */
  placeholder: string;
  confirmLabel: string;
  pendingLabel: string;
  tone?: 'default' | 'destructive';
  pending: boolean;
  /** The sentence for a failed attempt, or null. */
  failure: string | null;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useLiveErrors<string | undefined>(undefined, errorNow, [reason]);

  /** The check on what is on screen now. */
  function errorNow(): string | undefined {
    if (ReviewReasonSchema.safeParse(reason).success) return undefined;
    return reason.trim().length === 0
      ? 'Write the reason.'
      : 'Write between a few words and a short paragraph.';
  }

  function confirm() {
    const parsed = ReviewReasonSchema.safeParse(reason);
    setError(errorNow());
    if (!parsed.success) return;
    onConfirm(parsed.data);
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setReason('');
          setError(undefined);
        }
        onOpenChange(next);
      }}
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      pendingLabel={pendingLabel}
      tone={tone}
      pending={pending}
      onConfirm={confirm}
    >
      <div className="grid gap-3">
        <Field label={label} hint={hint} error={error}>
          <Textarea
            placeholder={placeholder}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        {failure ? <FormMessage>{failure}</FormMessage> : null}
      </div>
    </ConfirmDialog>
  );
}
