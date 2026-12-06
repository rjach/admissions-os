import { FormMessage } from '@aos/ui';
import { ApiError } from '@/lib/api-client';

/**
 * What a failed change says to the person. The API's message is shown for
 * expected refusals (it is written to be safe to show); anything else gets a
 * general line and the reference for support.
 */
export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  if (error instanceof ApiError && error.code !== 'internal') {
    return <FormMessage>{error.message}</FormMessage>;
  }
  const reference = error instanceof ApiError ? error.requestId : undefined;
  return (
    <FormMessage>
      Something went wrong.{' '}
      {reference ? (
        <>
          Reference <span className="font-mono">{reference}</span>
        </>
      ) : (
        'Check your connection and try again.'
      )}
    </FormMessage>
  );
}

/** The error for one field from the API's issue list, if any. */
export function issueFor(error: unknown, path: string): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  return error.issues?.find((issue) => issue.path === path)?.message;
}
