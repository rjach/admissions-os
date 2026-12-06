import { AGREEMENT_SEND_CHANNELS } from '@aos/shared';
import { ConfirmDialog, Field, FormMessage, SegmentedControl, toast } from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { recordAgreementSent } from '@/lib/agreements-actions';
import { documentFailureMessage } from '@/lib/document-errors';
import { SEND_CHANNEL_LABELS } from '@/lib/document-labels';
import { optionsOf } from '@/lib/labels';

type Channel = (typeof AGREEMENT_SEND_CHANNELS)[number];

/** Records that a person gave the agreement to the student, and how. Nothing is sent from here. */
export function RecordSentDialog({
  studentId,
  agreementId,
  onClose,
  onChanged,
}: {
  studentId: string;
  agreementId: string;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const [channel, setChannel] = useState<Channel>('in_person');
  const record = useMutation({
    mutationFn: () => recordAgreementSent(studentId, agreementId, channel),
    onSuccess: async () => {
      toast.success('Handover recorded');
      await onChanged();
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Record that the student has the agreement"
      description="Say how you gave it to them. This records the handover under your name; it does not send anything."
      confirmLabel="Record handover"
      pendingLabel="Recording"
      pending={record.isPending}
      onConfirm={() => record.mutate()}
    >
      <div className="grid gap-3">
        <Field label="How">
          <SegmentedControl<Channel>
            aria-label="How the student received it"
            value={channel}
            onChange={setChannel}
            options={optionsOf(AGREEMENT_SEND_CHANNELS, SEND_CHANNEL_LABELS)}
            size="sm"
          />
        </Field>
        {record.isError ? (
          <FormMessage>
            {documentFailureMessage(record.error, 'Could not record the handover. Try again.')}
          </FormMessage>
        ) : null}
      </div>
    </ConfirmDialog>
  );
}
