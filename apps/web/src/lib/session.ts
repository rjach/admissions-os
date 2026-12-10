import { type Session } from '@aos/shared';
import { queryOptions } from '@tanstack/react-query';
import { ApiError } from './api-client';
import { fetchSession } from './auth-api';

export const sessionKeys = {
  current: () => ['session'] as const,
};

export const sessionQueryOptions = queryOptions({
  queryKey: sessionKeys.current(),
  queryFn: ({ signal }) => fetchSession(signal),
  // Its readers decide where an ended session goes (the sign-in gate, the shell),
  // so the app-wide "session ended" handler leaves this query alone.
  meta: { readsSession: true },
});

/**
 * Whether the API refused because this browser's support session has ended.
 * Only the browser holding that session's cookie is told.
 */
export function isSupportSessionEnded(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'support_session_ended';
}

/**
 * Where a person lands when their session has ended. Support staff go back to
 * the support sign-in, which says their session ended; anyone else goes to the
 * ordinary sign-in. The API's refusal says so on a fresh load, when this tab
 * holds no earlier session.
 *
 * @param previous - The session last known in this tab, if any
 * @param refusal - The error that ended it, if any
 * @returns The navigation target
 */
export function signInAfterEnded(previous: Session | null | undefined, refusal?: unknown) {
  if (previous?.support || isSupportSessionEnded(refusal)) {
    return { to: '/support/sign-in', search: { ended: true } } as const;
  }
  return { to: '/sign-in' } as const;
}
