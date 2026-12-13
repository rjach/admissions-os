import { ORGANISATION_DATA_REQUEST_DUE_DAYS } from '@aos/shared';
import {
  Button,
  ConfirmDialog,
  Field,
  FormMessage,
  Input,
  Section,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { SupportContactLinks } from '@/components/support-contact';
import { ApiError } from '@/lib/api-client';
import { failureSentence } from '@/lib/restricted-errors';
import { requestOrganisationDeletion } from '@/lib/security-actions';
import { securityKeys } from '@/lib/security-api';

const EXPORT_FIRST =
  'Export your records first, from Export everything above. Visa refusals, health examinations, funds amounts, visa history and checklist facts are in no document file: they leave Admissions OS only in an export that includes sealed values.';

const WHAT_HAPPENS = `Nothing is deleted now. The request is recorded with a due date ${String(ORGANISATION_DATA_REQUEST_DUE_DAYS)} days from today, and Admissions OS sees it. You can withdraw it while it is open.`;

function deletionFailureText(error: unknown): string {
  if (error instanceof ApiError && error.code === 'invalid_input') {
    return 'The name does not match. Type the organisation’s name exactly as shown.';
  }
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'A deletion request is already open. Withdraw it first if you want to ask again.';
  }
  return failureSentence(
    error,
    'Could not record the request. Check your connection and try again.',
  );
}

function DeletionDialog({
  organisationName,
  onClose,
}: {
  organisationName: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [typed, setTyped] = useState('');
  const [nameError, setNameError] = useLiveErrors<string | undefined>(undefined, nameErrorNow, [
    typed,
  ]);
  const request = useMutation({
    mutationFn: () => requestOrganisationDeletion(typed.trim()),
    onSuccess: async () => {
      toast.success('Deletion request recorded');
      onClose();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: securityKeys.organisationDataRequests() }),
        queryClient.invalidateQueries({ queryKey: securityKeys.settings() }),
      ]);
    },
  });

  /** The check on what is on screen now. */
  function nameErrorNow(): string | undefined {
    if (typed.trim() !== organisationName.trim())
      return `Type ${organisationName} exactly, to show you mean it.`;
    return undefined;
  }

  function confirm() {
    const next = nameErrorNow();
    setNameError(next);
    if (next) return;
    request.mutate();
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      icon={<Trash2 />}
      tone="destructive"
      title="Ask to delete your organisation?"
      description={WHAT_HAPPENS}
      confirmLabel="Record the request"
      pendingLabel="Recording the request"
      pending={request.isPending}
      onConfirm={confirm}
    >
      <p className="text-[13px] leading-snug">{EXPORT_FIRST}</p>
      {/* A form, so Enter in the name confirms as the button does. */}
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          confirm();
        }}
      >
        <Field
          label="Type the organisation’s name to confirm"
          hint={organisationName}
          error={nameError}
        >
          <Input
            placeholder={organisationName}
            autoComplete="off"
            spellCheck={false}
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              // A half-typed name is not a mistake yet: the message waits for the next try.
              setNameError(undefined);
            }}
          />
        </Field>
      </form>
      {request.isError ? <FormMessage>{deletionFailureText(request.error)}</FormMessage> : null}
    </ConfirmDialog>
  );
}

/**
 * The owner records a request to delete the whole organisation. It deletes
 * nothing by itself.
 *
 * @param open - A deletion request is already open, so no second one is offered
 */
export function DeletionSection({
  organisationName,
  open,
  canRequest,
}: {
  organisationName: string;
  open: boolean;
  canRequest: boolean;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <Section
      title="Delete the organisation"
      description="For when your consultancy stops using Admissions OS."
    >
      <div className="grid gap-3 p-4">
        <p className="text-[13px] leading-snug">{WHAT_HAPPENS}</p>
        <p className="text-[13px] leading-snug">
          To ask about a deletion request, contact Admissions OS support at <SupportContactLinks />.
        </p>
        {open ? (
          <p className="text-muted-foreground text-[13px]">
            A deletion request is open. It is listed above, where you can withdraw it.
          </p>
        ) : canRequest ? (
          <div>
            <Button variant="destructive-ghost" onClick={() => setAsking(true)}>
              <Trash2 aria-hidden="true" />
              Ask to delete the organisation
            </Button>
          </div>
        ) : null}
      </div>
      {asking ? (
        <DeletionDialog organisationName={organisationName} onClose={() => setAsking(false)} />
      ) : null}
    </Section>
  );
}
