import { ToolReferenceSchema } from '@aos/shared';
import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';

/** The country pack lookups behind `/tools`. The same for everyone; no student data. */
export function toolReferenceQueryOptions() {
  return queryOptions({
    queryKey: ['tools', 'reference'] as const,
    queryFn: ({ signal }) => apiRequest('/tools/reference', ToolReferenceSchema, { signal }),
  });
}
