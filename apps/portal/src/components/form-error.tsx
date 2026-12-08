import { FormMessage } from '@aos/ui';
import { t } from '@/i18n/t';
import { ApiError } from '@/lib/api-client';

/**
 * A failed change, in words. Pages pass their own sentence for the refusals
 * they expect; anything else gets a general line and the reference to quote.
 * The API's own message text is never shown.
 */
export function FormError({ error, message }: { error: unknown; message?: string | undefined }) {
  if (!error) return null;
  if (message) return <FormMessage>{message}</FormMessage>;
  if (error instanceof ApiError && error.code === 'rate_limited') {
    return <FormMessage>{t('form.error.rateLimited')}</FormMessage>;
  }
  const reference = error instanceof ApiError ? error.requestId : undefined;
  return (
    <FormMessage>
      {reference ? t('form.error.reference', { reference }) : t('form.error.general')}
    </FormMessage>
  );
}

/** Whether a change was refused with this code. */
export function failedWith(error: unknown, code: ApiError['code']): boolean {
  return error instanceof ApiError && error.code === code;
}

/** Whether a change was refused with an issue on this input path, such as `body.givenBy`. */
export function refusedOn(error: unknown, path: string): boolean {
  return error instanceof ApiError && (error.issues ?? []).some((issue) => issue.path === path);
}
