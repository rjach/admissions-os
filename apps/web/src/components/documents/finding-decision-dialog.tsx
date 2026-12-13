import { FINDING_DECISIONS, ReviewReasonSchema, type FindingDecision } from '@aos/shared';
import {
  ConfirmDialog,
  Field,
  FormMessage,
  Label,
  SegmentedControl,
  Textarea,
  useLiveErrors,
} from '@aos/ui';
import { useId, useState } from 'react';
import { FINDING_DECISION_HINTS, FINDING_DECISION_LABELS } from '@/lib/document-ai-labels';

const DECISION_OPTIONS = FINDING_DECISIONS.map((value) => ({
  value,
  label: FINDING_DECISION_LABELS[value],
}));

/**
 * A named person's decision on one finding (`docs/03-workflows.md`, step 4):
 * resolved, accepted as a variation, or a new document requested, always
 * with a reason. The decision is final; the document itself is never changed.
 */
export function FindingDecisionDialog({
  open,
  observation,
  pending,
  failure,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  /** The finding in words, so the person sees what they decide on. */
  observation: string;
  pending: boolean;
  failure: string | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: (decision: { outcome: FindingDecision; reason: string }) => void;
}) {
  const [outcome, setOutcome] = useState<FindingDecision>('resolved');
  const [reason, setReason] = useState('');
  const [error, setError] = useLiveErrors<string | undefined>(undefined, errorNow, [reason]);
  const labelId = useId();
  const hintId = useId();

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
    onConfirm({ outcome, reason: parsed.data });
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setOutcome('resolved');
          setReason('');
          setError(undefined);
        }
        onOpenChange(next);
      }}
      title="Record a decision"
      description={observation}
      confirmLabel="Record decision"
      pendingLabel="Recording"
      pending={pending}
      onConfirm={confirm}
    >
      <div className="grid gap-4">
        <div className="grid gap-1.5">
          <Label id={labelId}>Decision</Label>
          <SegmentedControl
            value={outcome}
            onChange={setOutcome}
            options={DECISION_OPTIONS}
            aria-labelledby={labelId}
            aria-describedby={hintId}
          />
          <p id={hintId} className="text-muted-foreground text-[13px] leading-snug">
            {FINDING_DECISION_HINTS[outcome]}
          </p>
        </div>
        <Field
          label="Reason"
          hint="Kept with the decision and shown to colleagues. Say what you checked and which document shows it."
          error={error}
        >
          <Textarea
            placeholder="Write what you checked"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        {failure ? <FormMessage>{failure}</FormMessage> : null}
      </div>
    </ConfirmDialog>
  );
}
