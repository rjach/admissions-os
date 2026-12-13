import { LoadingState } from '@aos/ui';
import { t } from '@/i18n/t';

// Its own module, kept small: a route's pending component is in the first download (QA B-014), so it must not
// bring the error states and their illustrations with it.

/**
 * A page while its data loads: our mark and a caption, holding most of the
 * screen so nothing below it moves when the data arrives.
 */
export function PageLoading() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pt-6 pb-10 sm:px-6 md:pt-10">
      <LoadingState label={t('loading.page')} size="lg" className="min-h-[60vh]" />
    </div>
  );
}
