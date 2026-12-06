import { queryOptions } from '@tanstack/react-query';
import { fetchSession } from './auth-api';

export const sessionKeys = {
  current: () => ['session'] as const,
};

export const sessionQueryOptions = queryOptions({
  queryKey: sessionKeys.current(),
  queryFn: ({ signal }) => fetchSession(signal),
});
