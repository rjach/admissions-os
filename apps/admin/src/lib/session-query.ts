import { AdminSessionSchema } from '@aos/shared';
import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';

/**
 * Who is signed in. Kept apart from the other admin queries because every
 * signed-in screen checks it before loading, so it ships in the first download.
 */
export const sessionQuery = queryOptions({
  queryKey: ['admin', 'session'] as const,
  queryFn: ({ signal }) => apiRequest('/admin/auth/session', AdminSessionSchema, { signal }),
});
