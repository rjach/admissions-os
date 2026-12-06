import {
  AI_READING_UNAVAILABLE_EXPLANATIONS_EN,
  FINDINGS_DISCLAIMER_EN,
  type AiReadingStatus,
} from '@aos/shared';
import { Badge, Button, EmptyState, ListSkeleton, Skeleton } from '@aos/ui';
import { Info, Sparkles } from 'lucide-react';
import { ComingLaterIllustration, ErrorIllustration, NoAccessIllustration } from '@/illustrations';
import { ApiError } from '@/lib/api-client';
import { AI_OFF_STILL_WORKS } from '@/lib/document-ai-labels';

/*
  Pieces every AI reading and findings region shares: the AI mark, the
  disclaimer, the "AI reading is off" state, the no-access state and the
  skeleton. Kept together so each region says these the same way.
*/

/** Marks text or values a model produced (ai-guardrails.md, "Showing output"). */
export function AiMark({ children = 'Read by AI' }: { children?: string }) {
  return (
    <Badge tone="primary">
      <Sparkles aria-hidden="true" className="size-3" />
      {children}
    </Badge>
  );
}

/**
 * Said wherever findings are shown (claims-and-wording.md, "Always"). The
 * text comes from the API's view when it has loaded, else from shared.
 */
export function FindingsDisclaimer({ text = FINDINGS_DISCLAIMER_EN }: { text?: string }) {
  return (
    // A span, so it can sit inside a Section's description paragraph.
    <span className="text-muted-foreground flex items-start gap-2 text-[13px] leading-snug">
      <Info aria-hidden="true" className="mt-px size-4 shrink-0" />
      <span>{text}</span>
    </span>
  );
}

/**
 * The plain reason AI reading is off, and that the rest of the work goes on.
 * The API's own words win; older responses carry only the reason code.
 */
export function aiOffDescription(status: AiReadingStatus): string {
  const reason =
    status.explanationEn ?? AI_READING_UNAVAILABLE_EXPLANATIONS_EN[status.reason ?? 'not_set_up'];
  return `${reason} ${AI_OFF_STILL_WORKS}`;
}

export function AiOffState({ status }: { status: AiReadingStatus }) {
  return (
    <EmptyState
      illustration={ComingLaterIllustration}
      className="py-8"
      title="AI reading is off"
      description={aiOffDescription(status)}
    />
  );
}

/** For a role that may see the documents but not what AI read from them. */
export function AiNoAccessState() {
  return (
    <EmptyState
      illustration={NoAccessIllustration}
      className="py-8"
      title="Document checks are for file reviewers"
      description="Documentation officers, branch managers and the owner see what AI read and the findings. Ask one of them if you need to know."
    />
  );
}

/** A region loading: a heading line and rows, the shape of what arrives. */
export function AiRegionSkeleton({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div className="grid gap-3">
      <Skeleton className="h-4 w-40" />
      <ListSkeleton rows={rows} label={label} />
    </div>
  );
}

/**
 * A region that failed to load. The rest of the screen keeps working, so this
 * says only what is missing here. Never the raw error.
 */
export function AiRegionError({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: unknown;
  onRetry: () => void;
}) {
  if (error instanceof ApiError && error.code === 'forbidden') return <AiNoAccessState />;
  const requestId = error instanceof ApiError ? error.requestId : undefined;
  return (
    <EmptyState
      illustration={ErrorIllustration}
      className="py-8"
      title={title}
      description={
        requestId
          ? `Review and approval still work. Try again; if it keeps happening, tell support this reference: ${requestId}`
          : 'Review and approval still work. Check your connection and try again.'
      }
      action={
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try again
        </Button>
      }
    />
  );
}
