import { ListSkeleton, Skeleton } from '@aos/ui';

const TOTAL_TILES = 4;

/**
 * One student's fees while they load: the four total tiles, then rows. Its
 * own file because route skeletons ship in the first download; importing it
 * must not bring the fee screens with it (initial script budget, frontend.md).
 */
export function StudentFeesSkeleton() {
  return (
    <div className="grid gap-8">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-hidden="true">
        {Array.from({ length: TOTAL_TILES }, (_, index) => (
          <Skeleton key={index} className="h-[4.25rem] rounded-lg" />
        ))}
      </div>
      <ListSkeleton rows={3} label="Loading fees" />
    </div>
  );
}
