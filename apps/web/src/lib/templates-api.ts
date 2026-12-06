import {
  pageOf,
  TemplateListItemSchema,
  TemplateSchema,
  TemplateVersionSchema,
  type TemplateListQuery,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { segment, withQuery } from './query-string';

/* Reads for `/templates`. The changes are in templates-actions.ts. */

const TemplatePageSchema = pageOf(TemplateListItemSchema);
const VersionPageSchema = pageOf(TemplateVersionSchema);

/** Filters on the templates screen. Codes only, so they may sit in the address. */
export type TemplateFilters = Omit<TemplateListQuery, 'cursor' | 'limit'>;

export const templateKeys = {
  all: () => ['templates'] as const,
  lists: () => [...templateKeys.all(), 'list'] as const,
  list: (filters: TemplateFilters) => [...templateKeys.lists(), filters] as const,
  detail: (templateId: string) => [...templateKeys.all(), 'detail', templateId] as const,
  versions: (templateId: string) => [...templateKeys.all(), 'versions', templateId] as const,
};

export function templateListQueryOptions(filters: TemplateFilters) {
  return infiniteQueryOptions({
    queryKey: templateKeys.list(filters),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(withQuery('/templates', { ...filters, cursor: pageParam }), TemplatePageSchema, {
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/** A template with the text of its current version. */
export function templateQueryOptions(templateId: string) {
  return queryOptions({
    queryKey: templateKeys.detail(templateId),
    queryFn: ({ signal }) =>
      apiRequest(`/templates/${segment(templateId)}`, TemplateSchema, { signal }),
  });
}

export function templateVersionsQueryOptions(templateId: string) {
  return infiniteQueryOptions({
    queryKey: templateKeys.versions(templateId),
    queryFn: ({ pageParam, signal }) =>
      apiRequest(
        withQuery(`/templates/${segment(templateId)}/versions`, { cursor: pageParam }),
        VersionPageSchema,
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}
