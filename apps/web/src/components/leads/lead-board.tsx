import { type LeadBoard as LeadBoardData, type LeadStage } from '@aos/shared';
import { Badge, buttonVariants } from '@aos/ui';
import { Link } from '@tanstack/react-router';
import { LEAD_SOURCE_LABELS, LEAD_STAGE_LABELS, LEAD_STAGE_TONES } from '@/lib/labels';

/**
 * One column per stage with its count and first cards. Scrolls sideways on a
 * phone; each column links to the full list for that stage.
 */
export function LeadBoard({
  board,
  onShowStage,
}: {
  board: LeadBoardData;
  onShowStage: (stage: LeadStage) => void;
}) {
  return (
    <div className="relative -mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
      <ol className="flex min-w-max gap-3" aria-label="Leads by stage">
        {board.columns.map((column) => (
          <li key={column.stage} className="bg-muted/50 flex w-64 shrink-0 flex-col rounded-lg p-2">
            <h2 className="flex items-center justify-between px-1.5 pt-1 pb-2 text-[13px] font-semibold">
              <Badge tone={LEAD_STAGE_TONES[column.stage]} dot>
                {LEAD_STAGE_LABELS[column.stage]}
              </Badge>
              <span className="tabular text-muted-foreground font-medium">{column.count}</span>
            </h2>
            <ul className="grid gap-1.5" aria-label={LEAD_STAGE_LABELS[column.stage]}>
              {column.items.map((lead) => (
                <li key={lead.id} className="bg-card shadow-raised rounded-md px-3 py-2">
                  <Link
                    to="/leads/$leadId"
                    params={{ leadId: lead.id }}
                    className="block truncate text-[13px] font-medium hover:underline"
                  >
                    {lead.fullName}
                  </Link>
                  <p className="text-muted-foreground truncate text-xs">
                    {LEAD_SOURCE_LABELS[lead.source]} · {lead.owner?.name ?? 'Unassigned'}
                  </p>
                </li>
              ))}
            </ul>
            {column.count > column.items.length ? (
              <button
                type="button"
                onClick={() => onShowStage(column.stage)}
                className={buttonVariants({ variant: 'quiet', size: 'sm', className: 'mt-1.5' })}
              >
                {`Show all ${String(column.count)}`}
              </button>
            ) : column.count === 0 ? (
              <p className="text-faint-foreground px-1.5 py-3 text-xs">No leads at this stage</p>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
