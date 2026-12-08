import { QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from './api-client';

const SECONDS = 1000;
const MINUTES = 60 * SECONDS;

/** Data this fresh is shown from memory with no request at all. */
const STALE_TIME = 30 * SECONDS;
/** Unused data is dropped after this, which keeps memory flat in a tab left open all day. */
const GARBAGE_COLLECT_TIME = 5 * MINUTES;
const MAX_RETRIES = 2;
const FIRST_SERVER_ERROR_STATUS = 500;

/** Marks the session check every signed-in page makes first (lib/me-query.ts). */
export const SESSION_CHECK = 'sessionCheck';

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
   * revoked, or signed out in another tab), so the portal can return to sign-in.
   */
  onUnauthenticated?: () => void;
}

/**
 * The one query client of the app.
 *
 * @param options - What to do when the session ends while a screen is open
 * @returns A client with the app's freshness, memory and retry policy
 */
export function createQueryClient(options: QueryClientOptions = {}): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        // A first session check with no session is a visitor who has not signed in yet,
        // not an ended session: routes/_portal.tsx sends them to sign-in itself.
        if (query.meta?.[SESSION_CHECK] === true && query.state.data === undefined) return;
        if (error instanceof ApiError && error.code === 'unauthenticated') {
          options.onUnauthenticated?.();
        }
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
