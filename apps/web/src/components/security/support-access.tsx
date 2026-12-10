import { type SupportRequest } from '@aos/shared';
import { Badge, Button, ConfirmDialog, FormMessage, ListSkeleton, Section, toast } from '@aos/ui';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Eye } from 'lucide-react';
import { useState } from 'react';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { ApiError } from '@/lib/api-client';
import { formatDateTime, formatTime } from '@/lib/format';
import { restrictionMessage } from '@/lib/restricted-errors';
import { decideSupportRequest, type SupportDecision } from '@/lib/security-actions';
import { securityKeys, supportRequestsQueryOptions } from '@/lib/security-api';
import { sessionKeys } from '@/lib/session';
import { formatDuration, SUPPORT_STATE_LABELS, SUPPORT_STATE_TONES } from '@/lib/security-labels';

const MS_PER_MINUTE = 60_000;

/** What support will and will not see, said the same way wherever access is decided. */
const WHAT_SUPPORT_SEES =
  'Support will see what you see as owner: students, leads, notes, fees, agreements and WhatsApp conversations. They will not see sealed values such as passport numbers, open or download document files, export, or change anything. Every page they open, and every page they are refused, is recorded in your audit log.';

function decisionFailureText(error: unknown): string {
  const restriction = restrictionMessage(error);
  if (restriction) return restriction;
  if (error instanceof ApiError && (error.code === 'conflict' || error.code === 'not_found')) {
    return 'This request has changed since the page loaded. It may have run out or been decided already. Close this and check the list again.';
  }
  return 'Could not save the decision. Check your connection and try again.';
}

const DECISION_TOASTS: Record<SupportDecision, string> = {
  approve: 'Support access approved',
  deny: 'Support access denied',
  end: 'Support access ended',
};

function dialogText(decision: SupportDecision, request: SupportRequest, now: Date) {
  const length = formatDuration(request.durationMinutes);
  if (decision === 'approve') {
    const endsAt = new Date(now.getTime() + request.durationMinutes * MS_PER_MINUTE).toISOString();
    return {
      title: 'Approve support access?',
      description: `Admissions OS support can read your organisation’s records for ${length} from now, until about ${formatTime(endsAt)}. ${WHAT_SUPPORT_SEES} You can end access at any time on this page.`,
      confirmLabel: 'Approve',
      pendingLabel: 'Approving',
      tone: 'default' as const,
    };
  }
  if (decision === 'deny') {
    return {
      title: 'Deny support access?',
      description:
        'Admissions OS support will not be able to read your records for this request. They can ask again with a new request.',
      confirmLabel: 'Deny',
      pendingLabel: 'Denying',
      tone: 'default' as const,
    };
  }
  return {
    title: 'End support access now?',
    description:
      'Admissions OS support’s access ends at once, and any support session open now is signed out. To read your records again they must ask, and you must approve.',
    confirmLabel: 'End access',
    pendingLabel: 'Ending access',
    tone: 'destructive' as const,
  };
}

function DecisionDialog({
  request,
  decision,
  onClose,
}: {
  request: SupportRequest;
  decision: SupportDecision;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  // Fixed when the dialog opens, so the time shown does not move while it is read.
  const [openedAt] = useState(() => new Date());
  const decide = useMutation({
    mutationFn: () => decideSupportRequest(request.id, decision),
    onSuccess: async () => {
      toast.success(DECISION_TOASTS[decision]);
      onClose();
      // The session carries the owner's waiting count shown beside Security.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: securityKeys.supportRequests() }),
        queryClient.invalidateQueries({ queryKey: sessionKeys.current() }),
      ]);
    },
  });
  const text = dialogText(decision, request, openedAt);
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      icon={<Eye />}
      title={text.title}
      description={text.description}
      confirmLabel={text.confirmLabel}
      pendingLabel={text.pendingLabel}
      tone={text.tone}
      pending={decide.isPending}
      onConfirm={() => decide.mutate()}
    >
      {decide.isError ? <FormMessage>{decisionFailureText(decide.error)}</FormMessage> : null}
    </ConfirmDialog>
  );
}

function stateDetail(request: SupportRequest): string {
  const decidedBy = request.decidedBy?.name ?? 'a former colleague';
  switch (request.state) {
    case 'requested':
      return `Asked ${formatDateTime(request.requestedAt)} for ${formatDuration(request.durationMinutes)}.`;
    case 'active':
      return `Approved by ${decidedBy}. Access ends ${formatDateTime(request.accessEndsAt ?? request.requestedAt)}.`;
    case 'expired':
      return `Approved by ${decidedBy}. Access ended ${formatDateTime(request.accessEndsAt ?? request.requestedAt)}.`;
    case 'denied':
      return `Denied by ${decidedBy}, ${formatDateTime(request.decidedAt ?? request.requestedAt)}.`;
    case 'ended':
      return request.endedBy === 'support'
        ? `Ended by Admissions OS support, ${formatDateTime(request.endedAt ?? request.requestedAt)}.`
        : `Ended early by your organisation, ${formatDateTime(request.endedAt ?? request.requestedAt)}.`;
  }
}

/** "Support may read until …" while access is open; otherwise the state's own label. */
function stateLabel(request: SupportRequest): string {
  if (request.state === 'active' && request.accessEndsAt) {
    return `Support may read until ${formatDateTime(request.accessEndsAt)}`;
  }
  return SUPPORT_STATE_LABELS[request.state];
}

const AUDIT_LINK = 'text-primary-ink font-medium underline-offset-4 hover:underline';

/** The audit log filtered to what support opened, or was refused. */
function SupportAuditLinks() {
  return (
    <p className="text-muted-foreground mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
      <Link to="/compliance/audit" search={{ action: 'support.read' }} className={AUDIT_LINK}>
        Pages support opened
      </Link>
      <Link to="/compliance/audit" search={{ action: 'support.refused' }} className={AUDIT_LINK}>
        Pages support was refused
      </Link>
    </p>
  );
}

function SupportRequestRow({
  request,
  canDecide,
  onDecide,
}: {
  request: SupportRequest;
  canDecide: boolean;
  onDecide: (decision: SupportDecision) => void;
}) {
  const asked = formatDateTime(request.requestedAt);
  return (
    <RecordRow className="flex-wrap items-start">
      <div className="grid min-w-0 flex-1 basis-60 gap-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-medium">Admissions OS support</span>
          <Badge tone={SUPPORT_STATE_TONES[request.state]} dot>
            {stateLabel(request)}
          </Badge>
        </p>
        <p className="text-[13px] leading-relaxed break-words whitespace-pre-wrap">
          {request.reason}
        </p>
        <p className="text-muted-foreground text-xs">{stateDetail(request)}</p>
      </div>
      {canDecide && request.state === 'requested' ? (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() => onDecide('approve')}
            aria-label={`Approve the request of ${asked}`}
          >
            Approve
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onDecide('deny')}
            aria-label={`Deny the request of ${asked}`}
          >
            Deny
          </Button>
        </div>
      ) : null}
      {canDecide && request.state === 'active' ? (
        <Button
          size="sm"
          variant="destructive-ghost"
          onClick={() => onDecide('end')}
          aria-label={`End access for the request of ${asked}`}
        >
          End access now
        </Button>
      ) : null}
    </RecordRow>
  );
}

/**
 * Admissions OS support's requests to read the organisation's records, with
 * the owner's approve, deny and end. Support never sees anything without an
 * approval, and access ends by itself when the time asked for runs out.
 *
 * @param canDecide - False in a support session: support cannot decide its own access
 * @param canReadAudit - Shows links to the audit log filtered to support's reads and refusals
 */
export function SupportAccessSection({
  canDecide,
  canReadAudit,
}: {
  canDecide: boolean;
  canReadAudit: boolean;
}) {
  const requests = useInfiniteQuery(supportRequestsQueryOptions);
  const [deciding, setDeciding] = useState<{
    request: SupportRequest;
    decision: SupportDecision;
  } | null>(null);
  const items = requests.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <Section
      title="Support access"
      description="Admissions OS support can read your records only when you approve a request, and only for the time asked."
      card={false}
    >
      {canReadAudit ? <SupportAuditLinks /> : null}
      {requests.isPending ? (
        <ListSkeleton rows={2} label="Loading support requests" />
      ) : requests.isError ? (
        <ErrorState error={requests.error} onRetry={() => void requests.refetch()} />
      ) : items.length === 0 ? (
        <NoRecordsState
          title="No support requests"
          description="When Admissions OS support asks to read your records to help you, the request appears here with its reason, for you to approve or deny."
        />
      ) : (
        <>
          <RecordList label="Support requests">
            {items.map((request) => (
              <SupportRequestRow
                key={request.id}
                request={request}
                canDecide={canDecide}
                onDecide={(decision) => setDeciding({ request, decision })}
              />
            ))}
          </RecordList>
          <ShowMore
            hasNextPage={requests.hasNextPage}
            isFetchingNextPage={requests.isFetchingNextPage}
            isFetchNextPageError={requests.isFetchNextPageError}
            fetchNextPage={requests.fetchNextPage}
            failedText="Could not load more support requests. Try again."
          />
        </>
      )}
      {deciding ? (
        <DecisionDialog
          request={deciding.request}
          decision={deciding.decision}
          onClose={() => setDeciding(null)}
        />
      ) : null}
    </Section>
  );
}
