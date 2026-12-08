import { PortalMeSchema } from '@aos/shared';
import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { SESSION_CHECK } from './query-client';

/** Every portal query key starts here, so signing out can forget them all at once. */
export const PORTAL_KEY = 'portal';

/**
 * Who is signed in: first name, organisation, language and consent. Kept
 * apart from the other queries because every signed-in page checks it before
 * loading, so it ships in the first download.
 */
export const meQuery = queryOptions({
  queryKey: [PORTAL_KEY, 'me'] as const,
  queryFn: ({ signal }) => apiRequest('/portal/me', PortalMeSchema, { signal }),
  meta: { [SESSION_CHECK]: true },
});
