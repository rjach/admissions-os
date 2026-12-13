import { Skeleton } from '@aos/ui';
import { t } from '@/i18n/t';

// Its own module, kept small: a route's pending component is in the first download (QA B-014), so it must not
// bring the error states and their illustrations with it.

/**
 * A page while its data loads: the title block, then blocks in the shape of
 * the content, so nothing moves when the data arrives.
 *
 * @param blocks - The heights of the content blocks, as Tailwind classes
 */
export function PageSkeleton({ blocks = ['h-40', 'h-64'] }: { blocks?: readonly string[] }) {
  return (
    <div
      role="status"
      aria-label={t('loading.page')}
      className="mx-auto w-full max-w-2xl px-4 pt-6 pb-10 sm:px-6 md:pt-10"
    >
      <div className="mb-6 grid gap-2.5">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-72 max-w-full opacity-70" />
      </div>
      <div className="grid gap-8">
        {blocks.map((height, index) => (
          <Skeleton key={index} className={`${height} rounded-lg`} />
        ))}
      </div>
    </div>
  );
}
