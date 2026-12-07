import { type VisaStage, type VisaStages } from '@aos/shared';
import { Badge, Button, formatIsoDate, Skeleton } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ShowMore } from '@/components/record-list';
import { formatIntake } from '@/lib/format';
import { visaColumnQueryOptions } from '@/lib/visa-api';
import { VISA_STAGE_TONES } from '@/lib/visa-labels';

type Column = VisaStages['stages'][number];

const CARD_SKELETONS = 2;

/**
 * The visa board: one column per stage of the destination pack's visa track.
 * Columns sit in their own sideways-scrolling strip, so on a phone the strip
 * scrolls and the page does not. A column the pack's count says is empty
 * makes no request.
 */
export function VisaBoard({ columns }: { columns: readonly Column[] }) {
  return (
    <div
      role="region"
      aria-label="Visa cases by stage"
      tabIndex={0}
      className="focus-visible:ring-ring/40 relative -mx-4 overflow-x-auto overscroll-x-contain px-4 pb-2 outline-none focus-visible:ring-2 sm:mx-0 sm:px-0"
    >
      <ol className="flex min-w-max items-start gap-3">
        {columns.map((column) => (
          <BoardColumn key={column.code} column={column} />
        ))}
      </ol>
    </div>
  );
}

function BoardColumn({ column }: { column: Column }) {
  return (
    <li className="bg-muted/50 flex w-64 shrink-0 flex-col rounded-lg p-2">
      <h2 className="flex items-center justify-between gap-2 px-1.5 pt-1 pb-2 text-[13px] font-semibold">
        <Badge tone={VISA_STAGE_TONES[column.code]} dot>
          {column.name}
        </Badge>
        <span className="tabular text-muted-foreground font-medium">
          <span className="sr-only">Visa cases at this stage: </span>
          {column.count}
        </span>
      </h2>
      {column.count === 0 ? (
        <EmptyColumn />
      ) : (
        <ColumnCards stage={column.code} name={column.name} />
      )}
    </li>
  );
}

function EmptyColumn() {
  return <p className="text-faint-foreground px-1.5 py-3 text-xs">No cases at this stage</p>;
}

function ColumnCards({ stage, name }: { stage: VisaStage; name: string }) {
  const cards = useInfiniteQuery(visaColumnQueryOptions(stage));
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
        {items.map((visaCase) => (
          <li key={visaCase.id} className="bg-card shadow-raised rounded-md px-3 py-2">
            <Link
              to="/visa/$visaCaseId"
              params={{ visaCaseId: visaCase.id }}
              className="block truncate text-[13px] font-medium hover:underline"
            >
              {visaCase.student.fullName}
            </Link>
            <p className="text-muted-foreground truncate text-xs">{visaCase.provider.name}</p>
            <p className="text-faint-foreground tabular truncate text-xs">
              {`${visaCase.application.courseName} · ${formatIntake(visaCase.application.intake)}`}
            </p>
            {visaCase.furtherInformationDueOn ? (
              <p className="tabular mt-1 text-xs font-medium">
                {`Reply due ${formatIsoDate(visaCase.furtherInformationDueOn)}`}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      <ShowMore {...cards} failedText="Could not load more. Try again." />
    </>
  );
}
