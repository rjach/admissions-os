import { type Conversation, type InboxSuggestion, type InboxSuggestionKind } from '@aos/shared';
import { Button, EmptyState, FormMessage, Skeleton, todayIso } from '@aos/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookCheck, Info, Sparkles, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { AiMark } from '@/components/documents/ai-parts';
import { ErrorIllustration } from '@/illustrations';
import { requestSuggestion } from '@/lib/inbox-actions';
import { inboxKeys, suggestionQueryOptions } from '@/lib/inbox-api';
import { suggestionRequestFailureText } from '@/lib/inbox-errors';
import {
  ASSISTANCE_BLOCK_TEXT,
  DECLINE_REASON_TEXT,
  packIsCurrent,
  packLine,
  SUGGESTION_FAILURE_TEXT,
} from '@/lib/inbox-labels';

const CHECK_IT =
  'Written by AI. A person must check it before anything is sent. Nothing is sent by itself.';
const INSTRUCTIONS_IGNORED =
  'Some messages in this conversation contained instructions addressed to software. The assistant ignored them.';

function Note({ children }: { children: string }) {
  return (
    <p className="text-muted-foreground flex items-start gap-2 text-[13px] leading-snug">
      <Info aria-hidden="true" className="mt-px size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

function SuggestionText({ text }: { text: string }) {
  // Text, never HTML: model output is data (ai-guardrails.md).
  return (
    <p className="bg-muted rounded-md px-3 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap">
      {text}
    </p>
  );
}

const PACK_NOT_CURRENT =
  'A pack this draft used is not reviewed or is past its review date, so the draft names no documents. Check the requirements yourself before replying.';

type UseDraft = (text: string, suggestionId: string) => void;

/** The country packs a reply draft was grounded in, with their review state in words. */
function PacksUsed({ packs }: { packs: InboxSuggestion['packs'] }) {
  if (packs.length === 0) return null;
  const today = todayIso();
  return (
    <div className="grid gap-1.5">
      <ul aria-label="Packs used" className="grid gap-1">
        {packs.map((pack) => (
          <li
            key={`${pack.id}-${pack.version}`}
            className="text-muted-foreground flex items-start gap-2 text-[13px] leading-snug"
          >
            <BookCheck aria-hidden="true" className="mt-px size-4 shrink-0" />
            <span>{packLine(pack, today)}</span>
          </li>
        ))}
      </ul>
      {packs.every((pack) => packIsCurrent(pack, today)) ? null : (
        <p className="flex items-start gap-2 text-[13px] leading-snug">
          <TriangleAlert aria-hidden="true" className="text-warning mt-px size-4 shrink-0" />
          <span>{PACK_NOT_CURRENT}</span>
        </p>
      )}
    </div>
  );
}

/** What a ready suggestion says, by its outcome. */
function ReadySuggestion({
  suggestion,
  onUseDraft,
}: {
  suggestion: InboxSuggestion;
  /** Null while free text cannot be sent: the draft has nowhere to go. */
  onUseDraft: UseDraft | null;
}) {
  const draft = suggestion.text;
  const canUse =
    draft !== null &&
    (suggestion.outcome === 'reply' || suggestion.outcome === 'refer_to_documentation_officer');
  return (
    <div className="grid gap-3">
      {suggestion.outcome === 'refer_to_documentation_officer' ? (
        <Note>
          The contact asked about their visa chances. The assistant does not answer that; it
          suggests referring them to your documentation officer.
        </Note>
      ) : null}
      {suggestion.outcome === 'declined' ? (
        <Note>
          {suggestion.declineReason
            ? DECLINE_REASON_TEXT[suggestion.declineReason]
            : DECLINE_REASON_TEXT.out_of_scope}
        </Note>
      ) : null}
      {draft !== null ? <SuggestionText text={draft} /> : null}
      <PacksUsed packs={suggestion.packs} />
      {suggestion.instructionsFound ? (
        <p className="flex items-start gap-2 text-[13px] leading-snug">
          <TriangleAlert aria-hidden="true" className="text-warning mt-px size-4 shrink-0" />
          <span>{INSTRUCTIONS_IGNORED}</span>
        </p>
      ) : null}
      {canUse && !onUseDraft ? (
        <Note>The reply window is closed, so this draft cannot be sent as free text.</Note>
      ) : null}
      {canUse && onUseDraft ? (
        <div>
          <Button size="sm" variant="secondary" onClick={() => onUseDraft(draft, suggestion.id)}>
            Use this draft
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function SuggestionResult({
  conversationId,
  suggestionId,
  onUseDraft,
  onDismiss,
}: {
  conversationId: string;
  suggestionId: string;
  onUseDraft: UseDraft | null;
  onDismiss: () => void;
}) {
  const suggestion = useQuery(suggestionQueryOptions(conversationId, suggestionId));
  const data = suggestion.data;
  const title = data?.kind === 'summary' ? 'Summary' : 'Suggested reply';

  let body;
  if (suggestion.isPending || data?.status === 'queued') {
    body = (
      <div role="status" aria-label="Preparing the suggestion" className="grid gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    );
  } else if (suggestion.isError || data === undefined) {
    body = (
      <EmptyState
        illustration={ErrorIllustration}
        className="py-6"
        title="Could not load the suggestion"
        description="Check your connection and try again, or reply yourself."
        action={
          <Button variant="secondary" size="sm" onClick={() => void suggestion.refetch()}>
            Try again
          </Button>
        }
      />
    );
  } else if (data.status === 'failed') {
    body = (
      <EmptyState
        illustration={ErrorIllustration}
        className="py-6"
        title="No suggestion this time"
        description={
          data.failure ? SUGGESTION_FAILURE_TEXT[data.failure] : SUGGESTION_FAILURE_TEXT.interrupted
        }
      />
    );
  } else {
    body = <ReadySuggestion suggestion={data} onUseDraft={onUseDraft} />;
  }

  return (
    <section aria-label={title} className="bg-card shadow-raised grid gap-3 rounded-lg p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold">{title}</h3>
          <AiMark>Written by AI</AiMark>
        </div>
        <Button size="sm" variant="quiet" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
      <Note>{CHECK_IT}</Note>
      {body}
    </section>
  );
}

/**
 * "Suggest a reply" and "Summarise" for a conversation linked to a student who
 * consented. The draft goes into the reply box only when a person presses
 * "Use this draft"; it is never sent by itself (ai-guardrails.md).
 */
export function InboxAssistance({
  conversation,
  onUseDraft,
}: {
  conversation: Conversation;
  onUseDraft: UseDraft;
}) {
  const queryClient = useQueryClient();
  const [suggestionId, setSuggestionId] = useState<string | null>(null);
  const request = useMutation({
    mutationFn: (kind: InboxSuggestionKind) => requestSuggestion(conversation.id, kind),
    onSuccess: (result) => setSuggestionId(result.suggestionId),
    // The conversation's own view of why AI is off may have changed since it loaded.
    onError: () => queryClient.invalidateQueries({ queryKey: inboxKeys.detail(conversation.id) }),
  });
  const { available, blockedBy } = conversation.assistance;

  if (!available) {
    return (
      <p className="text-muted-foreground flex items-start gap-2 text-[13px] leading-snug">
        <Sparkles aria-hidden="true" className="mt-px size-4 shrink-0" />
        <span>
          {blockedBy ? ASSISTANCE_BLOCK_TEXT[blockedBy] : ASSISTANCE_BLOCK_TEXT.not_set_up}
        </span>
      </p>
    );
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          pending={request.isPending && request.variables === 'reply'}
          disabled={request.isPending}
          onClick={() => request.mutate('reply')}
        >
          <Sparkles aria-hidden="true" />
          Suggest a reply
        </Button>
        <Button
          size="sm"
          variant="secondary"
          pending={request.isPending && request.variables === 'summary'}
          disabled={request.isPending}
          onClick={() => request.mutate('summary')}
        >
          Summarise
        </Button>
      </div>
      {request.isError ? (
        <FormMessage>{suggestionRequestFailureText(request.error)}</FormMessage>
      ) : null}
      {suggestionId ? (
        <SuggestionResult
          key={suggestionId}
          conversationId={conversation.id}
          suggestionId={suggestionId}
          onUseDraft={conversation.textAllowed ? onUseDraft : null}
          onDismiss={() => setSuggestionId(null)}
        />
      ) : null}
    </div>
  );
}
