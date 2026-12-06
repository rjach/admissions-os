import { ApiError } from '@/lib/api-client';

/**
 * What a failed change says to the person. The API's message is shown for
 * expected refusals (it is written to be safe to show); anything else gets a
 * general line and the reference for support.
 */
export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  const message =
    error instanceof ApiError && error.code !== 'internal'
      ? error.message
      : `Something went wrong. ${error instanceof ApiError && error.requestId ? `Reference: ${error.requestId}` : 'Check your connection and try again.'}`;
  return (
    <p
      role="alert"
      className="border-destructive text-destructive rounded-md border px-3 py-2 text-sm"
    >
      {message}
    </p>
  );
}

/** The error for one field from the API's issue list, if any. */
export function issueFor(error: unknown, path: string): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  return error.issues?.find((issue) => issue.path === path)?.message;
}
