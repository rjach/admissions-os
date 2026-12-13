import {
  ORGANISATION_EXPORT_EXCLUSION_KINDS,
  ORGANISATION_EXPORT_EXCLUSIONS,
  ORGANISATION_EXPORT_KEEP_DAYS,
  ORGANISATION_EXPORT_LINK_SECONDS,
} from '@aos/shared';
import {
  Button,
  Checkbox,
  ConfirmDialog,
  Field,
  FormMessage,
  Input,
  Section,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { HardDriveDownload } from 'lucide-react';
import { useId, useState } from 'react';
import { ApiError } from '@/lib/api-client';
import { failureSentence } from '@/lib/restricted-errors';
import { requestOrganisationExport } from '@/lib/security-actions';
import { securityKeys } from '@/lib/security-api';

/*
  What the full export holds. What it leaves out, with the reason, is the
  shared list the API's export manifest also writes into manifest.json.
*/

const INCLUDED = [
  'Every record your organisation keeps in Admissions OS: leads, students, notes, tasks, checklists, applications, visa cases, fees, agreements, compliance records, portal messages, WhatsApp conversations, your audit log and the rest. One file for each kind of record.',
  'Every document file that passed the upload check.',
  'A manifest.json file that lists what is in the export and what is left out, with the reason.',
];

const EXCLUDED = ORGANISATION_EXPORT_EXCLUSION_KINDS.map((kind) => {
  const { what, why } = ORGANISATION_EXPORT_EXCLUSIONS[kind];
  return `${what} ${why}`;
});

const SECONDS_PER_MINUTE = 60;
/** The API's link lifetime, said in minutes. */
const LINK_MINUTES = Math.round(ORGANISATION_EXPORT_LINK_SECONDS / SECONDS_PER_MINUTE);

const SEALED_LABEL =
  'Include sealed values (passport numbers, dates of birth, visa refusals, health examinations, funds amounts)';
const SEALED_WARNING =
  'The file will contain these values unencrypted, in its sealed folder. Anyone with the file can read them. The request is recorded in your audit log as a sensitive export.';

function exportFailureText(error: unknown): string {
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'An export is already being prepared. Wait for it to be ready, then download it.';
  }
  if (error instanceof ApiError && error.code === 'invalid_input') {
    return 'The name does not match. Type the organisation’s name exactly as shown.';
  }
  return failureSentence(
    error,
    'Could not ask for the export. Check your connection and try again.',
  );
}

function FactList({ heading, items }: { heading: string; items: readonly string[] }) {
  const headingId = useId();
  return (
    <div className="grid gap-1.5">
      <h3 id={headingId} className="text-[13px] font-medium">
        {heading}
      </h3>
      <ul
        aria-labelledby={headingId}
        className="text-muted-foreground grid list-disc gap-1 pl-5 text-[13px] leading-snug"
      >
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Asks before the export. Sealed values are left out unless the owner ticks
 * the box and types the organisation's name again (founder, 10 December 2026).
 */
function ExportDialog({
  organisationName,
  onClose,
}: {
  organisationName: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const sealedId = useId();
  const [includeSealed, setIncludeSealed] = useState(false);
  const [typed, setTyped] = useState('');
  const [nameError, setNameError] = useLiveErrors<string | undefined>(undefined, nameErrorNow, [
    typed,
    includeSealed,
  ]);
  const request = useMutation({
    mutationFn: () => requestOrganisationExport(includeSealed ? typed.trim() : null),
    onSuccess: async () => {
      toast.success('Export requested');
      onClose();
      await queryClient.invalidateQueries({ queryKey: securityKeys.organisationDataRequests() });
    },
  });

  /** The check on what is on screen now. */
  function nameErrorNow(): string | undefined {
    if (includeSealed && typed.trim() !== organisationName.trim())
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
      icon={<HardDriveDownload />}
      title="Request a full export?"
      description="Admissions OS prepares one file of every record and document your organisation holds. It can take a while for a large organisation. The request is recorded in your audit log. Anyone with the file can read your students’ records, so keep it safe."
      confirmLabel="Request export"
      pendingLabel="Requesting export"
      pending={request.isPending}
      onConfirm={confirm}
    >
      <div className="grid gap-3">
        <div className="flex items-start gap-2">
          <Checkbox
            id={sealedId}
            className="mt-0.5"
            checked={includeSealed}
            onCheckedChange={(next) => setIncludeSealed(next === true)}
          />
          <label htmlFor={sealedId} className="text-sm leading-snug">
            {SEALED_LABEL}
          </label>
        </div>
        {includeSealed ? (
          <>
            <p className="text-[13px] leading-snug">{SEALED_WARNING}</p>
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
          </>
        ) : null}
      </div>
      {request.isError ? <FormMessage>{exportFailureText(request.error)}</FormMessage> : null}
    </ConfirmDialog>
  );
}

/**
 * The owner asks for one zip of everything the organisation holds. It is
 * prepared in the background; the list below shows when it is ready.
 *
 * @param preparing - An export is already waiting or being prepared
 * @param canRequest - The owner, outside a support session
 */
export function ExportSection({
  organisationName,
  preparing,
  canRequest,
}: {
  organisationName: string;
  preparing: boolean;
  canRequest: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  return (
    <Section
      title="Export everything"
      description="One zip file of your organisation’s records and documents, for your own copy or to move elsewhere."
    >
      <div className="grid gap-4 p-4">
        <FactList heading="What it contains" items={INCLUDED} />
        <FactList heading="What it leaves out" items={EXCLUDED} />
        <p className="text-[13px] leading-snug">
          {`Asking for the export and each download are recorded in your audit log. Each download link works for ${String(LINK_MINUTES)} minutes. The file is deleted ${String(ORGANISATION_EXPORT_KEEP_DAYS)} days after it is ready.`}
        </p>
        {canRequest ? (
          <div>
            <Button onClick={() => setConfirming(true)} disabled={preparing}>
              <HardDriveDownload aria-hidden="true" />
              {preparing ? 'Export being prepared' : 'Request an export'}
            </Button>
          </div>
        ) : null}
      </div>
      {confirming ? (
        <ExportDialog organisationName={organisationName} onClose={() => setConfirming(false)} />
      ) : null}
    </Section>
  );
}
