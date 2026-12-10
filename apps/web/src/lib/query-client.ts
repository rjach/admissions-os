import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from './api-client';
import { restrictionOf, type RestrictionCode } from './restricted-errors';

const SECONDS = 1000;
const MINUTES = 60 * SECONDS;

/** Data this fresh is shown from memory with no request at all. */
const STALE_TIME = 30 * SECONDS;
/** Unused data is dropped after this, which keeps memory flat in a tab left open all day. */
const GARBAGE_COLLECT_TIME = 5 * MINUTES;
const MAX_RETRIES = 2;
const FIRST_SERVER_ERROR_STATUS = 500;
/** Refusals that mean this browser's session has ended. */
const SESSION_ENDED_CODES: ReadonlySet<string> = new Set([
  'unauthenticated',
  'support_session_ended',
]);

/**
 * Retries only failures that can succeed on a second try. A 4xx answer
 * (no permission, not found, invalid input) will be the same every time, so
 * retrying it only wastes requests.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_RETRIES) return false;
  if (error instanceof ApiError) return error.status >= FIRST_SERVER_ERROR_STATUS;
  return true;
}

interface QueryClientOptions {
  /**
   * Called when a read is refused because the session has ended (expired,
   * revoked, or signed out in another tab), so the app can return to sign-in.
   */
  onUnauthenticated?: (refusal: ApiError) => void;
  /**
   * Called when a change is refused because the organisation is suspended or
   * the session is Admissions OS support's read-only one. Those refusals say
   * nothing about the form, so the app says them once, the same way, wherever
   * the change was made.
   */
  onRestricted?: (code: RestrictionCode) => void;
}

/**
 * The one query client of the app.
 *
 * @param options - What to do when the session ends, or a change is refused by a restriction
 * @returns A client with the app's freshness, memory and retry policy
 */
export function createQueryClient(options: QueryClientOptions = {}): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        // The session read reports an ended session to its own readers.
        if (query.meta?.readsSession === true) return;
        if (error instanceof ApiError && SESSION_ENDED_CODES.has(error.code)) {
          options.onUnauthenticated?.(error);
        }
      },
    }),
    mutationCache: new MutationCache({
      onError: (error) => {
        const restriction = restrictionOf(error);
        if (restriction) options.onRestricted?.(restriction);
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: STALE_TIME,
        gcTime: GARBAGE_COLLECT_TIME,
        retry: shouldRetry,
      },
      mutations: {
        // A change is never retried automatically: repeating a write is how duplicates happen.
        retry: false,
      },
    },
  });
}
