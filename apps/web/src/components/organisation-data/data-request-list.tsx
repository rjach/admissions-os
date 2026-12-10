import { type OrganisationDataRequest } from '@aos/shared';
import { Badge, Button, ConfirmDialog, FormMessage, toast } from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, ExternalLink, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { RecordList, RecordRow } from '@/components/record-list';
import { ApiError } from '@/lib/api-client';
import { formatDate, formatDateTime } from '@/lib/format';
import { restrictionMessage } from '@/lib/restricted-errors';
import { createOrganisationExportLink, withdrawOrganisationDeletion } from '@/lib/security-actions';
import { securityKeys } from '@/lib/security-api';
import {
  DATA_REQUEST_TONES,
  DELETION_STATUS_LABELS,
  EXPORT_STATUS_LABELS,
} from '@/lib/security-labels';

const BYTES_PER_MB = 1024 * 1024;

function sizeText(bytes: number): string {
  const megabytes = bytes / BYTES_PER_MB;
  return megabytes < 1 ? 'under 1 MB' : `${megabytes.toFixed(1)} MB`;
}

function downloadFailureText(error: unknown): string {
  const restriction = restrictionMessage(error);
  if (restriction) return restriction;
  if (error instanceof ApiError && (error.code === 'conflict' || error.code === 'not_found')) {
    return 'This export can no longer be downloaded. Its file may have been deleted. Request a new export.';
  }
  return 'Could not get the download link. Check your connection and try again.';
}

/**
 * Downloads an export through a link that works for a few minutes. The tab is
 * opened at the click, before the link exists, because a browser blocks a tab
 * opened later. If it is blocked anyway, the link is offered for one more
 * click. The link is never stored, cached or put in the address bar.
 */
function useDownloadExport() {
  const [blockedLink, setBlockedLink] = useState<string | null>(null);
  const download = useMutation({
    mutationFn: async ({ requestId, tab }: { requestId: string; tab: Window | null }) => ({
      link: await createOrganisationExportLink(requestId),
      tab,
    }),
    onSuccess: ({ link, tab }) => {
      if (tab) tab.location.replace(link.url);
      else setBlockedLink(link.url);
    },
    onError: (error, { tab }) => {
      tab?.close();
      toast.error(downloadFailureText(error));
    },
  });
  return {
    start: (requestId: string) => {
      setBlockedLink(null);
      const tab = window.open('', '_blank');
      // The new tab must not be able to reach back into this page.
      if (tab) tab.opener = null;
      download.mutate({ requestId, tab });
    },
    pendingFor: download.isPending ? download.variables.requestId : null,
    blockedLink,
    forgetBlockedLink: () => setBlockedLink(null),
  };
}

function exportDetail(request: OrganisationDataRequest): string {
  const asked = `Asked ${formatDateTime(request.requestedAt)} by ${request.requestedBy?.name ?? 'a former colleague'}.`;
  if (request.status === 'ready' && request.exportFile) {
    return `${asked} Ready ${formatDateTime(request.exportFile.readyAt)}, ${sizeText(request.exportFile.bytes)}. Can be downloaded until ${formatDateTime(request.exportFile.expiresAt)}.`;
  }
  if (request.status === 'failed') {
    return `${asked} It could not be prepared. Request a new export; if it fails again, contact Admissions OS.`;
  }
  if (request.status === 'completed') return `${asked} The file has been deleted.`;
  return `${asked} This page updates by itself when it is ready.`;
}

function deletionDetail(request: OrganisationDataRequest): string {
  const asked = `Asked ${formatDateTime(request.requestedAt)} by ${request.requestedBy?.name ?? 'a former colleague'}.`;
  if (request.status === 'withdrawn') {
    return `${asked} Withdrawn ${formatDateTime(request.withdrawnAt ?? request.requestedAt)}.`;
  }
  if (request.status === 'requested') {
    return `${asked} Due ${formatDate(request.dueAt)}. Nothing has been deleted.`;
  }
  return asked;
}

function WithdrawDialog({
  request,
  onClose,
}: {
  request: OrganisationDataRequest;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const withdraw = useMutation({
    mutationFn: () => withdrawOrganisationDeletion(request.id),
    onSuccess: async () => {
      toast.success('Deletion request withdrawn');
      onClose();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: securityKeys.organisationDataRequests() }),
        queryClient.invalidateQueries({ queryKey: securityKeys.settings() }),
      ]);
    },
  });
  const failure =
    restrictionMessage(withdraw.error) ??
    (withdraw.error instanceof ApiError && withdraw.error.code === 'conflict'
      ? 'This request is no longer open, so it cannot be withdrawn.'
      : 'Could not withdraw the request. Check your connection and try again.');
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      icon={<Undo2 />}
      title="Withdraw the deletion request?"
      description="The request is closed and nothing will be deleted because of it. Your records stay as they are."
      confirmLabel="Withdraw"
      pendingLabel="Withdrawing"
      pending={withdraw.isPending}
      onConfirm={() => withdraw.mutate()}
    >
      {withdraw.isError ? <FormMessage>{failure}</FormMessage> : null}
    </ConfirmDialog>
  );
}

/**
 * The organisation's export and deletion requests, newest first. A ready
 * export offers Download; an open deletion request offers Withdraw.
 *
 * @param canAct - The owner, outside a support session
 */
export function OrganisationDataRequestRows({
  requests,
  canAct,
}: {
  requests: OrganisationDataRequest[];
  canAct: boolean;
}) {
  const download = useDownloadExport();
  const [withdrawing, setWithdrawing] = useState<OrganisationDataRequest | null>(null);
  return (
    <>
      {download.blockedLink ? (
        <a
          href={download.blockedLink}
          target="_blank"
          rel="noopener noreferrer"
          onClick={download.forgetBlockedLink}
          className="text-primary-ink mb-3 inline-flex items-center gap-1 text-[13px] font-medium hover:underline"
        >
          <ExternalLink aria-hidden="true" className="size-3.5" />
          The browser blocked the new tab. Download the export
        </a>
      ) : null}
      <RecordList label="Export and deletion requests">
        {requests.map((request) => {
          const isExport = request.kind === 'export';
          const asked = formatDateTime(request.requestedAt);
          return (
            <RecordRow key={request.id} className="flex-wrap items-start">
              <div className="grid min-w-0 flex-1 basis-60 gap-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-sm font-medium">
                    {isExport ? 'Full export' : 'Deletion of the organisation'}
                  </span>
                  <Badge tone={DATA_REQUEST_TONES[request.status]} dot>
                    {isExport
                      ? EXPORT_STATUS_LABELS[request.status]
                      : DELETION_STATUS_LABELS[request.status]}
                  </Badge>
                  {request.includesSealedValues ? (
                    <Badge tone="warning">Includes sealed values</Badge>
                  ) : null}
                  {request.overdue ? (
                    <Badge tone="warning" dot>
                      Admissions OS has not completed this yet
                    </Badge>
                  ) : null}
                </p>
                <p className="text-muted-foreground text-xs leading-snug">
                  {isExport ? exportDetail(request) : deletionDetail(request)}
                </p>
              </div>
              {canAct && isExport && request.status === 'ready' && request.exportFile ? (
                <Button
                  size="sm"
                  onClick={() => download.start(request.id)}
                  pending={download.pendingFor === request.id}
                  aria-label={`Download the export asked ${asked}`}
                >
                  <Download aria-hidden="true" />
                  {download.pendingFor === request.id ? 'Getting the link' : 'Download'}
                </Button>
              ) : null}
              {canAct && !isExport && request.status === 'requested' ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setWithdrawing(request)}
                  aria-label={`Withdraw the deletion request asked ${asked}`}
                >
                  Withdraw
                </Button>
              ) : null}
            </RecordRow>
          );
        })}
      </RecordList>
      {withdrawing ? (
        <WithdrawDialog request={withdrawing} onClose={() => setWithdrawing(null)} />
      ) : null}
    </>
  );
}
