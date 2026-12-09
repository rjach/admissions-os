import { ORGANISATION_EXPORT_KEEP_DAYS, ORGANISATION_EXPORT_LINK_SECONDS } from '@aos/shared';
import { Button, ConfirmDialog, FormMessage, Section, toast } from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { HardDriveDownload } from 'lucide-react';
import { useState } from 'react';
import { ApiError } from '@/lib/api-client';
import { restrictionMessage } from '@/lib/restricted-errors';
import { requestOrganisationExport } from '@/lib/security-actions';
import { securityKeys } from '@/lib/security-api';

/*
  What the full export holds and leaves out. Kept in step by hand with the
  API's export manifest (apps/api/src/modules/organisation-data/export-manifest.ts),
  which writes the same reasons into the zip's manifest.json.
*/

const INCLUDED = [
  'Every record your organisation keeps in Admissions OS: leads, students, notes, tasks, checklists, applications, visa cases, fees, agreements, compliance records, portal messages, WhatsApp conversations, your audit log and the rest. One file for each kind of record.',
  'Every document file that passed the upload check.',
  'A manifest.json file that lists what is in the export and what is left out, with the reason.',
];

const EXCLUDED = [
  'Sensitive values kept sealed: dates of birth, passport numbers, visa history, health examinations, visa refusals, funds amounts and what was read from documents. They are not written into a file in clear. Staff can still read them in Admissions OS through the recorded reveal.',
  'Document files still being checked, or rejected by the check.',
  'Sign-in secrets and one-time codes, which are stored only as hashes, and your WhatsApp connection credential.',
  'Admissions OS’s own billing records and internal notes. Your plan, invoices and payments are on the billing page.',
  'Admissions OS’s background work queue, and which person at Admissions OS asked for support access.',
];

const SECONDS_PER_MINUTE = 60;
/** The API's link lifetime, said in minutes. */
const LINK_MINUTES = Math.round(ORGANISATION_EXPORT_LINK_SECONDS / SECONDS_PER_MINUTE);

function exportFailureText(error: unknown): string {
  const restriction = restrictionMessage(error);
  if (restriction) return restriction;
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'An export is already being prepared. Wait for it to be ready, then download it.';
  }
  return 'Could not ask for the export. Check your connection and try again.';
}

function FactList({ heading, items }: { heading: string; items: readonly string[] }) {
  return (
    <div className="grid gap-1.5">
      <h3 className="text-[13px] font-medium">{heading}</h3>
      <ul className="text-muted-foreground grid list-disc gap-1 pl-5 text-[13px] leading-snug">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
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
  preparing,
  canRequest,
}: {
  preparing: boolean;
  canRequest: boolean;
}) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const request = useMutation({
    mutationFn: requestOrganisationExport,
    onSuccess: async () => {
      toast.success('Export requested');
      setConfirming(false);
      await queryClient.invalidateQueries({ queryKey: securityKeys.organisationDataRequests() });
    },
  });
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
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        icon={<HardDriveDownload />}
        title="Request a full export?"
        description="Admissions OS prepares one file of every record and document your organisation holds. It can take a while for a large organisation. The request is recorded in your audit log. Anyone with the file can read your students’ records, so keep it safe."
        confirmLabel="Request export"
        pendingLabel="Requesting export"
        pending={request.isPending}
        onConfirm={() => request.mutate()}
      >
        {request.isError ? <FormMessage>{exportFailureText(request.error)}</FormMessage> : null}
      </ConfirmDialog>
    </Section>
  );
}
