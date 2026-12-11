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
} from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { BranchSelect } from '@/components/pickers';
import { ApiError } from '@/lib/api-client';
import { startWhatsAppConnect } from '@/lib/whatsapp-api';
import { goToConnectDialog, openConnectPopup } from '@/lib/whatsapp-popup';
import { failureSentence } from '@/lib/restricted-errors';

function failureText(error: unknown): string {
  if (error instanceof ApiError && error.code === 'unavailable') {
    return 'WhatsApp is not set up on this server yet.';
  }
  if (error instanceof ApiError && error.code === 'not_found') {
    return 'This office is closed or no longer available. Choose another.';
  }
  return failureSentence(error, 'Could not start the connection. Try again.');
}

/**
 * Starts Embedded Signup: the owner picks the office whose enquiries arrive on
 * the number, then signs in to Meta in a popup and chooses the number there.
 *
 * @param onStarted - Called with the popup (null when blocked) once Meta's dialog is open
 */
export function ConnectWhatsAppDialog({
  onStarted,
  onClose,
}: {
  onStarted: (popup: Window | null) => void;
  onClose: () => void;
}) {
  const [branchId, setBranchId] = useState('');
  const [showError, setShowError] = useState(false);
  const [blockedAddress, setBlockedAddress] = useState(false);
  const start = useMutation({
    mutationFn: ({ branch }: { branch: string; popup: Window | null }) =>
      startWhatsAppConnect(branch),
    onSuccess: (result, { popup }) => {
      if (!goToConnectDialog(popup, result.dialogUrl)) {
        setBlockedAddress(true);
        return;
      }
      onStarted(popup);
      onClose();
    },
    onError: (_error, { popup }) => popup?.close(),
  });

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowError(true);
    setBlockedAddress(false);
    if (branchId === '') return;
    // Opened now, on the click, so the browser does not block it.
    start.mutate({ branch: branchId, popup: openConnectPopup() });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !start.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={handleSubmit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Connect a WhatsApp number</DialogTitle>
            <DialogDescription>
              Meta opens in a new window. Sign in with the Meta account that owns your WhatsApp
              Business number and choose the number. The request expires after a few minutes; you
              can start again.
            </DialogDescription>
          </DialogHeader>
          <Field
            label="Office"
            hint="New enquiries on this number become leads in this office."
            error={showError && branchId === '' ? 'Choose an office.' : undefined}
          >
            <BranchSelect value={branchId} onChange={setBranchId} />
          </Field>
          {start.isError ? <FormMessage>{failureText(start.error)}</FormMessage> : null}
          {blockedAddress ? (
            <FormMessage>Meta’s address could not be opened. Try again.</FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={start.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={start.isPending}>
              {start.isPending ? 'Opening Meta' : 'Continue to Meta'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
