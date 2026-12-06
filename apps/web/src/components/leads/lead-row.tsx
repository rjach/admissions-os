import { type LeadListItem } from '@aos/shared';
import { Badge } from '@aos/ui';
import { Link } from '@tanstack/react-router';
import { RecordRow } from '@/components/record-list';
import { describeDue } from '@/lib/format';
import { LEAD_SOURCE_LABELS, LEAD_STAGE_LABELS, LEAD_STAGE_TONES } from '@/lib/labels';

const DUE_TONES = { overdue: 'danger', today: 'warning', later: 'neutral' } as const;

/** One enquiry in a list: who, where from, who owns it, what happens next. */
export function LeadRow({
  lead,
  branchName,
  now,
}: {
  lead: LeadListItem;
  branchName: string;
  now: Date;
}) {
  const due = lead.nextActionDueAt ? describeDue(lead.nextActionDueAt, now) : null;
  return (
    <RecordRow>
      <div className="min-w-0 flex-1">
        <Link
          to="/leads/$leadId"
          params={{ leadId: lead.id }}
          className="block truncate text-sm font-medium hover:underline"
        >
          {lead.fullName}
        </Link>
        <p className="text-muted-foreground truncate text-[13px]">
          {LEAD_SOURCE_LABELS[lead.source]} · {branchName} · {lead.owner?.name ?? 'Unassigned'}
        </p>
        {lead.nextAction ? (
          <p className="text-faint-foreground mt-0.5 truncate text-xs">
            {`Next: ${lead.nextAction}`}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1.5 sm:flex-row sm:items-center">
        {due ? (
          <Badge tone={DUE_TONES[due.tone]} className="tabular">
            {due.label}
          </Badge>
        ) : null}
        <Badge tone={LEAD_STAGE_TONES[lead.stage]} dot>
          {LEAD_STAGE_LABELS[lead.stage]}
        </Badge>
      </div>
    </RecordRow>
  );
}
