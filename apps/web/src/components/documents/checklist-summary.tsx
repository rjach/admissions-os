import type { Checklist } from '@aos/shared';
import { Badge, Button } from '@aos/ui';
import { CircleAlert, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  FACT_LABELS,
  FILE_REVIEW_STATE_LABELS,
  FILE_REVIEW_STATE_TONES,
} from '@/lib/document-labels';
import { documentTypeName } from '@/lib/document-type-names';
import { formatDate } from '@/lib/format';
import { settledCount } from './checklist-groups';

type ChecklistContent = NonNullable<Checklist['checklist']>;

function factLabel(name: string): string {
  return Object.entries(FACT_LABELS).find(([fact]) => fact === name)?.[1] ?? name;
}

/** A line of the summary that needs attention, with words, an icon and a tone. */
function Notice({ tone, children }: { tone: 'warning' | 'info'; children: ReactNode }) {
  const Icon = tone === 'warning' ? TriangleAlert : CircleAlert;
  return (
    <div
      className={
        tone === 'warning'
          ? 'bg-warning/10 flex items-start gap-2.5 rounded-md px-3 py-2.5 text-[13px] leading-snug'
          : 'bg-muted flex items-start gap-2.5 rounded-md px-3 py-2.5 text-[13px] leading-snug'
      }
    >
      <Icon
        aria-hidden="true"
        className={
          tone === 'warning'
            ? 'text-warning mt-px size-4 shrink-0'
            : 'text-muted-foreground mt-px size-4 shrink-0'
        }
      />
      <div className="grid min-w-0 gap-1">{children}</div>
    </div>
  );
}

/**
 * Where the file stands: who built the checklist and from which pack
 * versions, how much is settled, and what needs attention. A pack past its
 * review date or still in draft is said plainly (country-rules-and-research.md).
 */
export function ChecklistSummary({
  checklist,
  onRecordFacts,
}: {
  checklist: ChecklistContent;
  /** Opens the facts form; absent when this person cannot build the checklist. */
  onRecordFacts?: () => void;
}) {
  const { settled, total } = settledCount(checklist.items);
  const stalePacks = checklist.packVersions.filter((pack) => pack.isPastReview);
  const draftPacks = checklist.packVersions.filter((pack) => pack.status === 'draft');
  const builtBy = checklist.generatedBy?.name ?? 'a former colleague';
  return (
    <div className="mb-6 grid gap-3">
      <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
        <Badge tone={FILE_REVIEW_STATE_TONES[checklist.fileReviewState]} dot>
          {FILE_REVIEW_STATE_LABELS[checklist.fileReviewState]}
        </Badge>
        <span className="tabular">{`${String(settled)} of ${String(total)} settled`}</span>
        <span>{`Built ${formatDate(checklist.generatedAt)} by ${builtBy}`}</span>
        <span>
          {`Packs: ${checklist.packVersions
            .map((pack) => `${pack.code} ${pack.version}, review by ${formatDate(pack.nextReview)}`)
            .join('; ')}`}
        </span>
      </div>
      {checklist.fileApproval ? (
        <p className="text-[13px]">
          {`File approved by ${checklist.fileApproval.approvedBy?.name ?? 'a former colleague'} on ${formatDate(checklist.fileApproval.approvedAt)}.`}
        </p>
      ) : null}
      {stalePacks.length > 0 ? (
        <Notice tone="warning">
          <p>
            {`Past its review date: ${stalePacks.map((pack) => pack.code).join(', ')}. Requirements may have changed. Check them on the official site before relying on this checklist.`}
          </p>
        </Notice>
      ) : null}
      {draftPacks.length > 0 ? (
        <Notice tone="info">
          <p>
            {`Draft, not yet released: ${draftPacks.map((pack) => pack.code).join(', ')}. Its requirements are still being checked against their sources.`}
          </p>
        </Notice>
      ) : null}
      {checklist.undetermined.length > 0 ? (
        <Notice tone="warning">
          <p className="font-medium">
            {checklist.undetermined.length === 1
              ? 'One document is undecided because a fact is not recorded.'
              : `${String(checklist.undetermined.length)} documents are undecided because facts are not recorded.`}
          </p>
          <ul className="grid gap-1.5">
            {checklist.undetermined.map((rule) => (
              <li key={rule.ruleId} className="grid gap-0.5">
                <span>{documentTypeName(rule.documentType, rule.nameEn)}</span>
                {/* The facts' labels exactly as the facts form shows them, so they are easy to find. */}
                <span className="text-muted-foreground">
                  {`Facts to record: ${rule.missingFacts.map(factLabel).join('; ')}`}
                </span>
              </li>
            ))}
          </ul>
          {onRecordFacts ? (
            <Button
              variant="link"
              size="sm"
              className="h-auto justify-self-start p-0"
              onClick={onRecordFacts}
            >
              Record the facts and rebuild
            </Button>
          ) : null}
        </Notice>
      ) : null}
    </div>
  );
}
