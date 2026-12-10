import { type Session } from '@aos/shared';
import { queryOptions } from '@tanstack/react-query';
import { fetchSession } from './auth-api';

export const sessionKeys = {
  current: () => ['session'] as const,
};

export const sessionQueryOptions = queryOptions({
  queryKey: sessionKeys.current(),
  queryFn: ({ signal }) => fetchSession(signal),
});

/**
 * Where a person lands when their session has ended. Support staff go back to
 * the support sign-in, which says their session ended; anyone else goes to the
 * ordinary sign-in.
 *
 * @param previous - The session last known in this tab, if any
 * @returns The navigation target
 */
export function signInAfterEnded(previous: Session | null | undefined) {
  if (previous?.support) return { to: '/support/sign-in', search: { ended: true } } as const;
  return { to: '/sign-in' } as const;
}
