import {
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  ListSkeleton,
  SegmentedControl,
  toast,
} from '@aos/ui';
import {
  SUPPORT_REASON_MAX_LENGTH,
  SUPPORT_REASON_MIN_LENGTH,
  type AdminSupportRequest,
  type SupportAccessState,
  type SupportHandoffCode,
} from '@aos/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { KeyRound, LifeBuoy, ShieldOff } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { FormError, issueFor } from '@/components/form-error';
import { LoadMore } from '@/components/load-more';
import { ReasonField, reasonError } from '@/components/reason-field';
import { ErrorState, NoRecordsState } from '@/components/states';
import { CODE_LIFETIME_MINUTES, SupportCode } from '@/components/support-code';
import { TenantPage } from '@/components/tenant-page';
import { adminKeys } from '@/lib/admin-api';
import { useAdminSession } from '@/lib/admin-session';
import { formatDateTime, formatTime } from '@/lib/format';
import { useStaffNames } from '@/lib/staff-names';
import { supportChanges, supportKeys, supportRequestsQuery } from '@/lib/support-api';

const SHOWN_TO_OWNER =
  'The organisation’s owner reads this when deciding. Kept in the admin audit log with your name.';

const DURATIONS = [
  { value: '15', label: '15 min' },
  { value: '30', label: '30 min' },
  { value: '60', label: '1 hour' },
  { value: '120', label: '2 hours' },
  { value: '240', label: '4 hours' },
] as const;
type Duration = (typeof DURATIONS)[number]['value'];

const OPEN_STATES: readonly SupportAccessState[] = ['requested', 'active'];

const supportReasonError = (reason: string) => reasonError(reason, SUPPORT_REASON_MIN_LENGTH);

/** The state in words. Approved access names the time it ends; an ended one says who ended it. */
function stateOf(request: AdminSupportRequest): {
  label: string;
  tone: 'neutral' | 'primary' | 'success' | 'warning' | 'danger';
} {
  switch (request.state) {
    case 'requested':
      return { label: 'Waiting for the owner', tone: 'warning' };
    case 'active':
      return {
        label: request.accessEndsAt
          ? `Approved until ${formatTime(request.accessEndsAt)}`
          : 'Approved',
        tone: 'success',
      };
    case 'expired':
      return { label: 'Expired', tone: 'neutral' };
    case 'denied':
      return { label: 'Denied by the owner', tone: 'danger' };
    case 'ended':
      return {
        label: request.endedBy === 'member' ? 'Ended by the organisation' : 'Ended by support',
        tone: 'neutral',
      };
  }
}

function minutesLabel(minutes: number): string {
  return (
    DURATIONS.find((duration) => Number(duration.value) === minutes)?.label ??
    `${String(minutes)} min`
  );
}

function useSupportChange<TResult>(
  organisationId: string,
  send: (body: Record<string, unknown>) => Promise<TResult>,
  onSuccess: (result: TResult) => void,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: async (result) => {
      onSuccess(result);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: supportKeys.requests(organisationId) }),
        queryClient.invalidateQueries({ queryKey: adminKeys.tenant(organisationId) }),
      ]);
    },
  });
}

function RequestDialog({
  organisationId,
  organisationName,
  onClose,
}: {
  organisationId: string;
  organisationName: string;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [duration, setDuration] = useState<Duration>('60');
  const [checked, setChecked] = useState(false);
  const request = useSupportChange(
    organisationId,
    (body) => supportChanges.request(organisationId, body),
    () => {
      toast.success('Access requested', {
        description:
          'The owner decides in their security settings. Nothing opens until they approve.',
      });
      onClose();
    },
  );

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (supportReasonError(reason)) return;
    request.mutate({ reason, durationMinutes: Number(duration) });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !request.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Ask {organisationName} for access</DialogTitle>
            <DialogDescription>
              Read only, in the staff app, for the time you choose from the owner’s approval. Every
              page you open is written to their audit log as Admissions OS support.
            </DialogDescription>
          </DialogHeader>
          <ReasonField
            value={reason}
            onChange={setReason}
            hint={SHOWN_TO_OWNER}
            maxLength={SUPPORT_REASON_MAX_LENGTH}
            placeholder="For example: you asked us on the phone why a document does not show on the checklist"
            error={
              (checked ? supportReasonError(reason) : undefined) ??
              issueFor(request.error, 'body.reason')
            }
          />
          <Field label="For how long" hint="Counted from the owner’s approval. Four hours at most.">
            <SegmentedControl value={duration} onChange={setDuration} options={DURATIONS} />
          </Field>
          <FormError error={request.error} />
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={request.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={request.isPending}>
              {request.isPending ? 'Asking' : 'Ask for access'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Asks for a reason, then shows the one-time code once. Closing forgets it. */
function OpenSessionDialog({
  organisationId,
  request,
  onClose,
}: {
  organisationId: string;
  request: AdminSupportRequest;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const [received, setReceived] = useState<{ handoff: SupportHandoffCode; at: number } | null>(
    null,
  );
  const open = useSupportChange(
    organisationId,
    (body) => supportChanges.open(organisationId, request.id, body),
    (handoff) => setReceived({ handoff, at: Date.now() }),
  );

  function close() {
    if (open.isPending) return;
    // The code is held in this dialog only. Closing drops it; opening again issues a new one.
    setReceived(null);
    open.reset();
    onClose();
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (supportReasonError(reason)) return;
    open.mutate({ reason });
  }

  return (
    <Dialog open onOpenChange={(next) => !next && close()}>
      <DialogContent className="sm:max-w-lg">
        {received ? (
          <>
            <DialogHeader>
              <DialogTitle>Your one-time code</DialogTitle>
              <DialogDescription>
                It signs you in to this organisation’s staff app, read only, until the approved time
                ends.
              </DialogDescription>
            </DialogHeader>
            <SupportCode handoff={received.handoff} receivedAt={received.at} />
            <DialogFooter>
              <Button variant="secondary" onClick={close}>
                Done
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form noValidate onSubmit={submit} className="grid gap-5">
            <DialogHeader>
              <DialogTitle>Open a support session</DialogTitle>
              <DialogDescription>
                {`You get a code to type into the staff app. It works once, for ${String(CODE_LIFETIME_MINUTES)} minutes. Opening again replaces it.`}
              </DialogDescription>
            </DialogHeader>
            <ReasonField
              value={reason}
              onChange={setReason}
              hint="The organisation sees this step in its audit log. Kept in the admin audit log with your name."
              maxLength={SUPPORT_REASON_MAX_LENGTH}
              placeholder="For example: checking the checklist the owner asked about"
              error={
                (checked ? supportReasonError(reason) : undefined) ??
                issueFor(open.error, 'body.reason')
              }
            />
            <FormError error={open.error} />
            <DialogFooter>
              <Button variant="secondary" onClick={close} disabled={open.isPending}>
                Cancel
              </Button>
              <Button type="submit" pending={open.isPending}>
                {open.isPending ? 'Opening' : 'Get code'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EndDialog({
  organisationId,
  request,
  onClose,
}: {
  organisationId: string;
  request: AdminSupportRequest;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const end = useSupportChange(
    organisationId,
    (body) => supportChanges.end(organisationId, request.id, body),
    () => {
      toast.success('Support access ended', {
        description: 'Any open support session for this organisation has stopped.',
      });
      onClose();
    },
  );
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      icon={<ShieldOff />}
      tone="destructive"
      title={request.state === 'requested' ? 'Withdraw this request?' : 'End support access now?'}
      description={
        request.state === 'requested'
          ? 'The owner can no longer approve it. Ask again if you still need access.'
          : 'Every support session on this request stops at once. The owner sees this in their audit log.'
      }
      confirmLabel={request.state === 'requested' ? 'Withdraw request' : 'End access'}
      pendingLabel="Ending"
      pending={end.isPending}
      onConfirm={() => {
        setChecked(true);
        if (!supportReasonError(reason)) end.mutate({ reason });
      }}
    >
      <div className="grid gap-3">
        <ReasonField
          value={reason}
          onChange={setReason}
          maxLength={SUPPORT_REASON_MAX_LENGTH}
          placeholder="For example: question answered on the call"
          error={
            (checked ? supportReasonError(reason) : undefined) ?? issueFor(end.error, 'body.reason')
          }
        />
        <FormError error={end.error} />
      </div>
    </ConfirmDialog>
  );
}

type Task = { kind: 'open' | 'end'; request: AdminSupportRequest } | { kind: 'request' } | null;

function RequestRow({
  request,
  canManage,
  onTask,
}: {
  request: AdminSupportRequest;
  canManage: boolean;
  onTask: (task: Task) => void;
}) {
  const session = useAdminSession();
  const staff = useStaffNames();
  const state = stateOf(request);
  const mine = request.requestedByStaffId === session.staff.id;
  const who = mine ? 'You' : staff.nameOf(request.requestedByStaffId);
  return (
    <li className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start">
      <div className="flex min-w-0 flex-1 gap-3">
        <Avatar name={who} size="md" className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge tone={state.tone} dot>
              {state.label}
            </Badge>
            <span className="text-muted-foreground text-xs">
              {minutesLabel(request.durationMinutes)}
            </span>
          </div>
          <p className="mt-1 text-[13px] leading-relaxed break-words">“{request.reason}”</p>
          <p className="text-faint-foreground mt-1 text-xs">
            {`Asked by ${who}, ${formatDateTime(request.requestedAt)} UTC`}
          </p>
        </div>
      </div>
      {canManage && OPEN_STATES.includes(request.state) ? (
        <div className="flex shrink-0 flex-wrap gap-2 pl-10 sm:pl-0">
          {request.state === 'active' && mine ? (
            <Button size="sm" onClick={() => onTask({ kind: 'open', request })}>
              <KeyRound aria-hidden="true" />
              Open session
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" onClick={() => onTask({ kind: 'end', request })}>
            {request.state === 'requested' ? 'Withdraw' : 'End'}
          </Button>
        </div>
      ) : null}
    </li>
  );
}

function SupportBody({
  organisationId,
  organisationName,
  canManage,
}: {
  organisationId: string;
  organisationName: string;
  canManage: boolean;
}) {
  const requests = useInfiniteQuery(supportRequestsQuery(organisationId));
  const [task, setTask] = useState<Task>(null);
  const items = requests.data?.pages.flatMap((page) => page.items) ?? [];
  const hasOpen = items.some((request) => OPEN_STATES.includes(request.state));
  const askButton =
    canManage && !hasOpen ? (
      <Button size="sm" onClick={() => setTask({ kind: 'request' })}>
        <LifeBuoy aria-hidden="true" />
        Ask for access
      </Button>
    ) : null;
  const close = () => setTask(null);

  return (
    <section aria-label="Support access" className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground max-w-prose text-[13px]">
          {hasOpen
            ? 'One request is open. End or withdraw it before asking again.'
            : 'Reading this organisation’s records needs the owner’s approval, for a limited time, read only.'}
        </p>
        {items.length ? askButton : null}
      </div>
      {requests.isPending ? (
        <ListSkeleton rows={3} label="Loading support requests" />
      ) : requests.isError ? (
        <ErrorState error={requests.error} onRetry={() => void requests.refetch()} />
      ) : items.length === 0 ? (
        <NoRecordsState
          title="No support requests"
          description="Ask the owner for read-only access when you need to see their records to help them."
          action={askButton}
        />
      ) : (
        <ul className="bg-card shadow-raised divide-y rounded-lg">
          {items.map((request) => (
            <RequestRow key={request.id} request={request} canManage={canManage} onTask={setTask} />
          ))}
        </ul>
      )}
      <LoadMore
        hasMore={requests.hasNextPage}
        loading={requests.isFetchingNextPage}
        onLoad={() => void requests.fetchNextPage()}
      />
      {task?.kind === 'request' ? (
        <RequestDialog
          organisationId={organisationId}
          organisationName={organisationName}
          onClose={close}
        />
      ) : null}
      {task?.kind === 'open' ? (
        <OpenSessionDialog organisationId={organisationId} request={task.request} onClose={close} />
      ) : null}
      {task?.kind === 'end' ? (
        <EndDialog organisationId={organisationId} request={task.request} onClose={close} />
      ) : null}
    </section>
  );
}

/** Support sessions for one tenant: ask, see the owner's answer, open with a code, end. */
export function SupportAccessScreen({
  organisationId,
  canManage,
}: {
  organisationId: string;
  canManage: boolean;
}) {
  return (
    <TenantPage organisationId={organisationId} tab="support" loadingLabel="Loading support access">
      {(tenant) => (
        <SupportBody
          organisationId={organisationId}
          organisationName={tenant.organisation.name}
          canManage={canManage}
        />
      )}
    </TenantPage>
  );
}
