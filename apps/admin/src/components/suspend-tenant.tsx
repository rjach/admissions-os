import { Button, ConfirmDialog, toast } from '@aos/ui';
import type { TenantDetail } from '@aos/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Ban, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { FormError, issueFor } from '@/components/form-error';
import { ReasonField, reasonError } from '@/components/reason-field';
import { adminChanges, adminKeys } from '@/lib/admin-api';

type Organisation = TenantDetail['organisation'];

/** What suspension does, from docs/12-platform-admin.md, "Suspension". */
const SUSPEND_EFFECT =
  'Nothing is deleted. From their next click, staff can still sign in, read, export everything and pay, but cannot add students, upload or send messages. Students keep their portal for downloads. Background work such as WhatsApp sends waits until you restore.';
const RESTORE_EFFECT =
  'Staff can make changes again from their next click. Work that waited while suspended, including queued WhatsApp messages, runs now.';

function StatusDialog({
  organisation,
  onClose,
}: {
  organisation: Organisation;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const suspending = organisation.status === 'active';
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const change = useMutation({
    mutationFn: () =>
      suspending
        ? adminChanges.suspendTenant(organisation.id, { reason })
        : adminChanges.restoreTenant(organisation.id, { reason }),
    onSuccess: async () => {
      toast.success(
        suspending ? `${organisation.name} suspended` : `${organisation.name} restored`,
        {
          description: 'The tenant sees this in its audit log as Admissions OS support.',
        },
      );
      onClose();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: adminKeys.tenant(organisation.id) }),
        queryClient.invalidateQueries({ queryKey: adminKeys.tenantLists }),
      ]);
    },
  });

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      icon={suspending ? <Ban /> : <RotateCcw />}
      tone={suspending ? 'destructive' : 'default'}
      title={suspending ? `Suspend ${organisation.name}?` : `Restore ${organisation.name}?`}
      description={suspending ? SUSPEND_EFFECT : RESTORE_EFFECT}
      confirmLabel={suspending ? 'Suspend tenant' : 'Restore tenant'}
      pendingLabel={suspending ? 'Suspending' : 'Restoring'}
      pending={change.isPending}
      onConfirm={() => {
        setChecked(true);
        if (!reasonError(reason)) change.mutate();
      }}
    >
      <div className="grid gap-3">
        <ReasonField
          value={reason}
          onChange={setReason}
          error={
            (checked ? reasonError(reason) : undefined) ?? issueFor(change.error, 'body.reason')
          }
          placeholder={
            suspending
              ? 'For example: invoice unpaid 60 days after reminders'
              : 'For example: payment received'
          }
        />
        <FormError error={change.error} />
      </div>
    </ConfirmDialog>
  );
}

/**
 * Suspend an active tenant or restore a suspended one, with a reason. Only
 * for roles with `tenant.suspend`; the API decides again.
 */
export function SuspendTenantButton({ organisation }: { organisation: Organisation }) {
  const [open, setOpen] = useState(false);
  const suspending = organisation.status === 'active';
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {suspending ? <Ban aria-hidden="true" /> : <RotateCcw aria-hidden="true" />}
        {suspending ? 'Suspend' : 'Restore'}
      </Button>
      {open ? <StatusDialog organisation={organisation} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
