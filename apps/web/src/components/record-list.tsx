import { Button, cn, FormMessage } from '@aos/ui';
import type { ReactNode } from 'react';

/**
 * One raised card with a divider between rows, the shape of every list.
 *
 * Long lists: rows carry `content-visibility: auto`, so the browser skips
 * laying out and painting rows that are off screen. Lists grow a page at a
 * time with "Show more", and this keeps a list of several hundred rows cheap
 * without a virtualisation package or inline geometry styles.
 */
export function RecordList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="bg-card shadow-raised divide-y rounded-lg">
      {children}
    </ul>
  );
}

/** One row of a RecordList. */
export function RecordRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <li
      className={cn(
        'flex items-center gap-3 px-4 py-3 [contain-intrinsic-size:auto_60px] [content-visibility:auto]',
        className,
      )}
    >
      {children}
    </li>
  );
}

/**
 * Loads the next page of a cursor list, and says so when that fails. The
 * rows already shown stay.
 */
export function ShowMore({
  hasNextPage,
  isFetchingNextPage,
  isFetchNextPageError,
  fetchNextPage,
  failedText,
}: {
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => unknown;
  /** The whole sentence, such as "Could not load more students. Try again." */
  failedText: string;
}) {
  return (
    <>
      {hasNextPage ? (
        <Button
          variant="secondary"
          size="sm"
          className="mt-4 w-full"
          onClick={() => void fetchNextPage()}
          pending={isFetchingNextPage}
        >
          {isFetchingNextPage ? 'Loading more' : 'Show more'}
        </Button>
      ) : null}
      {isFetchNextPageError ? (
        <div className="mt-2">
          <FormMessage>{failedText}</FormMessage>
        </div>
      ) : null}
    </>
  );
}

/** Filters above a list: stacked on a phone, in a row from a small tablet up. */
export function FilterBar({ children }: { children: ReactNode }) {
  return (
    <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center lg:[&>*]:w-48">
      {children}
    </div>
  );
}
