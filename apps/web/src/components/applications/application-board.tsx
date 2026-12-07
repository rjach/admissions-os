import { type ApplicationStage, type ApplicationStages } from '@aos/shared';
import { Badge, Button, cn, Skeleton } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ShowMore } from '@/components/record-list';
import { formatIntake } from '@/lib/format';
import { APPLICATION_STAGE_TONES } from '@/lib/application-labels';
import { boardColumnQueryOptions, type BoardFilters } from '@/lib/applications-api';

type Column = ApplicationStages['stages'][number];

const CARD_SKELETONS = 2;

/**
 * The applications board: one column per stage from the destination pack.
 * Columns sit in their own sideways-scrolling strip, so on a phone the strip
 * scrolls and the page does not. Each column loads its own first page; an
 * empty column (by the pack's count) makes no request at all.
 */
export function ApplicationBoard({
  columns,
  filters,
}: {
  columns: readonly Column[];
  filters: BoardFilters;
}) {
  // The counts from `/applications/stages` ignore the provider and intake filters,
  // so with a filter set every column asks, and shows what it found instead.
  const filtered = Object.keys(filters).length > 0;
  return (
    <div
      role="region"
      aria-label="Applications by stage"
      tabIndex={0}
      className="focus-visible:ring-ring/40 relative -mx-4 overflow-x-auto overscroll-x-contain px-4 pb-2 outline-none focus-visible:ring-2 sm:mx-0 sm:px-0"
    >
      <ol className="flex min-w-max items-start gap-3">
        {columns.map((column) => (
          <BoardColumn key={column.code} column={column} filters={filters} filtered={filtered} />
        ))}
      </ol>
    </div>
  );
}

function BoardColumn({
  column,
  filters,
  filtered,
}: {
  column: Column;
  filters: BoardFilters;
  filtered: boolean;
}) {
  const known = !filtered && column.count === 0;
  return (
    <li
      className={cn(
        'bg-muted/50 flex w-64 shrink-0 flex-col rounded-lg p-2',
        column.sideState && 'bg-muted/30',
      )}
    >
      <h2 className="flex items-center justify-between gap-2 px-1.5 pt-1 pb-2 text-[13px] font-semibold">
        <Badge tone={APPLICATION_STAGE_TONES[column.code]} dot>
          {column.name}
        </Badge>
        {filtered ? null : (
          <span className="tabular text-muted-foreground font-medium">
            <span className="sr-only">Applications at this stage: </span>
            {column.count}
          </span>
        )}
      </h2>
      {known ? (
        <EmptyColumn />
      ) : (
        <ColumnCards stage={column.code} name={column.name} filters={filters} />
      )}
    </li>
  );
}

function EmptyColumn() {
  return <p className="text-faint-foreground px-1.5 py-3 text-xs">No applications at this stage</p>;
}

function ColumnCards({
  stage,
  name,
  filters,
}: {
  stage: ApplicationStage;
  name: string;
  filters: BoardFilters;
}) {
  const cards = useInfiniteQuery(boardColumnQueryOptions(stage, filters));
  if (cards.isPending) {
    return (
      <div role="status" aria-label={`Loading ${name}`} className="grid gap-1.5">
        {Array.from({ length: CARD_SKELETONS }, (_, index) => (
          <Skeleton key={index} className="h-16 rounded-md" />
        ))}
      </div>
    );
  }
  if (cards.isError) {
    return (
      <div className="grid gap-1.5 px-1.5 py-2">
        <p className="text-muted-foreground text-xs">Could not load this column.</p>
        <Button variant="secondary" size="sm" onClick={() => void cards.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  const items = cards.data.pages.flatMap((page) => page.items);
  if (items.length === 0) return <EmptyColumn />;
  return (
    <>
      <ul className="grid grid-cols-1 gap-1.5" aria-label={name}>
        {items.map((application) => (
          <li key={application.id} className="bg-card shadow-raised rounded-md px-3 py-2">
            <Link
              to="/applications/$applicationId"
              params={{ applicationId: application.id }}
              className="block truncate text-[13px] font-medium hover:underline"
            >
              {application.student.fullName}
            </Link>
            <p className="text-muted-foreground truncate text-xs">{application.provider.name}</p>
            <p className="text-faint-foreground tabular truncate text-xs">
              {`${application.courseName} · ${formatIntake(application.intake)}`}
            </p>
          </li>
        ))}
      </ul>
      <ShowMore {...cards} failedText="Could not load more. Try again." />
    </>
  );
}
