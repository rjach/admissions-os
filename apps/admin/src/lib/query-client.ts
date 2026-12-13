import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api-client';

const SECONDS = 1000;
const MINUTES = 60 * SECONDS;

/** Data this fresh is shown from memory with no request at all. */
const STALE_TIME = 30 * SECONDS;
/** Unused data is dropped after this, which keeps memory flat in a tab left open all day. */
const GARBAGE_COLLECT_TIME = 5 * MINUTES;
const MAX_RETRIES = 2;
const FIRST_SERVER_ERROR_STATUS = 500;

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

export function createQueryClient(): QueryClient {
  return new QueryClient({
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

/**
 * Starts a screen's data from its route loader without holding up navigation.
 * The screen shows its own loading state while this runs and its own error state if
 * it fails, so the failure is not handled a second time here.
 */
export function startLoading(load: Promise<unknown>): void {
  load.catch(() => undefined);
}
