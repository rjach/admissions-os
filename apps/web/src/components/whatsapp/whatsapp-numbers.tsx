import { type WhatsAppConnectAttempt, type WhatsAppNumber } from '@aos/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  FormMessage,
  Loader,
  toast,
} from '@aos/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, MoreHorizontal, Phone, RefreshCw, Unplug } from 'lucide-react';
import { useState } from 'react';
import { useBranchNames } from '@/components/pickers';
import { RecordList, RecordRow } from '@/components/record-list';
import { formatDate, formatDateTime } from '@/lib/format';
import {
  CONNECT_FAILURE_FALLBACK,
  CONNECT_FAILURE_TEXT,
  TEMPLATE_SYNC_FAILURE_FALLBACK,
  TEMPLATE_SYNC_FAILURE_TEXT,
} from '@/lib/inbox-labels';
import {
  disconnectWhatsApp,
  syncWhatsAppTemplates,
  templateSyncQueryOptions,
  whatsAppKeys,
} from '@/lib/whatsapp-api';
import { NumberTemplates } from './number-templates';
import { failureSentence, restrictionOf } from '@/lib/restricted-errors';

function templateCountText(count: number): string {
  if (count === 0) return 'No templates fetched';
  return count === 1 ? '1 template' : `${String(count)} templates`;
}

function connectionText(number: WhatsAppNumber): string {
  if (number.status === 'disconnected') {
    return `Disconnected on ${formatDate(number.disconnectedAt ?? number.connectedAt)}`;
  }
  return number.connectedBy
    ? `Connected on ${formatDate(number.connectedAt)} by ${number.connectedBy.name}`
    : `Connected on ${formatDate(number.connectedAt)}`;
}

/** Where the number's template sync stands, in words. */
function TemplateSyncLine({ channelAccountId }: { channelAccountId: string }) {
  const sync = useQuery(templateSyncQueryOptions(channelAccountId));
  if (sync.isPending) {
    return (
      <span className="text-muted-foreground inline-flex items-center gap-1.5 text-[13px]">
        <Loader className="size-3.5" />
        Loading the template status
      </span>
    );
  }
  if (sync.isError) {
    return <span className="text-[13px]">Could not load the template status.</span>;
  }
  const { status, failure, templateCount, lastSyncedAt } = sync.data;
  if (status === 'queued' || status === 'running') {
    return <span className="text-[13px]">Fetching templates from Meta</span>;
  }
  return (
    <span className="grid gap-0.5 text-[13px]">
      <span>
        {lastSyncedAt
          ? `${templateCountText(templateCount)}, last fetched ${formatDateTime(lastSyncedAt)}`
          : 'Templates not fetched yet'}
      </span>
      {status === 'failed' ? (
        <span className="text-destructive flex items-start gap-1.5">
          <CircleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0" />
          {failure
            ? (TEMPLATE_SYNC_FAILURE_TEXT[failure] ?? TEMPLATE_SYNC_FAILURE_FALLBACK)
            : TEMPLATE_SYNC_FAILURE_FALLBACK}
        </span>
      ) : null}
    </span>
  );
}

function DisconnectDialog({ number, onClose }: { number: WhatsAppNumber; onClose: () => void }) {
  const queryClient = useQueryClient();
  const disconnect = useMutation({
    mutationFn: () => disconnectWhatsApp(number.id),
    onSuccess: async () => {
      toast.success('Number disconnected');
      await queryClient.invalidateQueries({ queryKey: whatsAppKeys.settings() });
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Disconnect ${number.displayNumber}`}
      description="New messages to this number stop arriving in the inbox, and nothing can be sent from it. Conversations so far stay. To remove our app at Meta as well, do it in Meta Business settings."
      confirmLabel="Disconnect"
      pendingLabel="Disconnecting"
      tone="destructive"
      icon={<Unplug aria-hidden="true" />}
      pending={disconnect.isPending}
      onConfirm={() => disconnect.mutate()}
    >
      {disconnect.isError ? (
        <FormMessage>
          {failureSentence(
            disconnect.error,
            'Could not disconnect the number. It may already be disconnected.',
          )}
        </FormMessage>
      ) : null}
    </ConfirmDialog>
  );
}

function NumberMenu({
  number,
  onSync,
  onDisconnect,
}: {
  number: WhatsAppNumber;
  onSync: () => void;
  onDisconnect: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="quiet" size="icon-sm" aria-label={`Manage ${number.displayNumber}`}>
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onSync}>
          <RefreshCw aria-hidden="true" />
          Fetch templates from Meta
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem tone="destructive" onSelect={onDisconnect}>
          <Unplug aria-hidden="true" />
          Disconnect
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NumberRow({ number, canManage }: { number: WhatsAppNumber; canManage: boolean }) {
  const queryClient = useQueryClient();
  const branchName = useBranchNames();
  const [disconnecting, setDisconnecting] = useState(false);
  const connected = number.status === 'connected';
  const sync = useMutation({
    mutationFn: () => syncWhatsAppTemplates(number.id),
    onSuccess: (status) => {
      toast.success('Template fetch started');
      queryClient.setQueryData(whatsAppKeys.templateSync(number.id), status);
    },
    onError: (error) => {
      // A suspension or a support session already has its own toast.
      if (!restrictionOf(error)) toast.error('Could not start the template fetch. Try again.');
    },
  });
  return (
    <RecordRow className="items-start">
      <Phone aria-hidden="true" className="text-faint-foreground mt-0.5 size-4 shrink-0" />
      <div className="grid min-w-0 flex-1 gap-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
          <span className="tabular">{number.displayNumber}</span>
          <Badge tone={connected ? 'success' : 'neutral'} dot>
            {connected ? 'Connected' : 'Disconnected'}
          </Badge>
        </p>
        <div className="text-muted-foreground grid gap-0.5 text-[13px]">
          {number.verifiedName ? <span>{number.verifiedName}</span> : null}
          <span>{`Enquiries go to ${branchName(number.branchId)}`}</span>
          <span>{connectionText(number)}</span>
          {connected ? <TemplateSyncLine channelAccountId={number.id} /> : null}
        </div>
        {connected ? (
          <div className="text-muted-foreground mt-2 grid gap-2 border-t pt-3 text-[13px]">
            <h3 className="text-foreground text-[13px] font-medium">Templates</h3>
            <NumberTemplates
              channelAccountId={number.id}
              displayNumber={number.displayNumber}
              canManage={canManage}
            />
          </div>
        ) : null}
      </div>
      {canManage && connected ? (
        <NumberMenu
          number={number}
          onSync={() => sync.mutate()}
          onDisconnect={() => setDisconnecting(true)}
        />
      ) : null}
      {disconnecting ? (
        <DisconnectDialog number={number} onClose={() => setDisconnecting(false)} />
      ) : null}
    </RecordRow>
  );
}

/** The office's WhatsApp numbers: connected first, as the API orders them. */
export function WhatsAppNumberList({
  numbers,
  canManage,
}: {
  numbers: readonly WhatsAppNumber[];
  canManage: boolean;
}) {
  return (
    <RecordList label="WhatsApp numbers">
      {numbers.map((number) => (
        <NumberRow key={number.id} number={number} canManage={canManage} />
      ))}
    </RecordList>
  );
}

/** The latest connect attempt, when it is still running or it failed. */
export function ConnectAttemptNotice({ attempt }: { attempt: WhatsAppConnectAttempt | null }) {
  if (attempt?.status === 'queued') {
    return (
      <p role="status" className="bg-muted mb-4 rounded-md px-3 py-2.5 text-[13px]">
        Connecting your number with Meta. This usually takes less than a minute.
      </p>
    );
  }
  if (attempt?.status !== 'failed') return null;
  const reason = attempt.errorCode
    ? (CONNECT_FAILURE_TEXT[attempt.errorCode] ?? CONNECT_FAILURE_FALLBACK)
    : CONNECT_FAILURE_FALLBACK;
  return (
    <div className="bg-destructive/10 mb-4 flex items-start gap-2 rounded-md px-3 py-2.5 text-[13px] leading-snug">
      <CircleAlert aria-hidden="true" className="text-destructive mt-px size-4 shrink-0" />
      <span>{`The connection started ${formatDateTime(attempt.createdAt)} did not finish. ${reason}`}</span>
    </div>
  );
}
