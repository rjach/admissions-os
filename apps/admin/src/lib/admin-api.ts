import {
  AdminAuditPageSchema,
  CreateTenantResultSchema,
  FlagPageSchema,
  KnownFlagListSchema,
  InviteStaffResultSchema,
  OrganisationStatusChangeResultSchema,
  PlanChangeResultSchema,
  PlanListSchema,
  SetFlagResultSchema,
  StaffChangeResultSchema,
  StaffPageSchema,
  TenantDetailSchema,
  TenantPageSchema,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';

/**
 * Every admin API read as a TanStack Query definition, and every change as a
 * function. Keys come from one factory so a change invalidates exactly what
 * it changed.
 */

export const adminKeys = {
  tenants: (search: string) => ['admin', 'tenants', 'list', search] as const,
  allTenants: ['admin', 'tenants'] as const,
  tenantLists: ['admin', 'tenants', 'list'] as const,
  tenant: (organisationId: string) => ['admin', 'tenants', 'detail', organisationId] as const,
  plans: ['admin', 'plans'] as const,
  flags: (organisationId: string | undefined) => ['admin', 'flags', organisationId ?? ''] as const,
  allFlags: ['admin', 'flags'] as const,
  knownFlags: (organisationId: string | undefined) =>
    ['admin', 'flags', 'known', organisationId ?? ''] as const,
  allStaff: ['admin', 'staff'] as const,
  audit: (filters: AuditFilters) =>
    ['admin', 'audit', filters.staffId ?? '', filters.action ?? ''] as const,
};

export interface AuditFilters {
  staffId?: string | undefined;
  action?: string | undefined;
}

/** `?a=1&b=2` from the values that are set; empty when none is. */
export function queryString(values: Record<string, string | undefined>): string {
  const parameters = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value) parameters.set(key, value);
  }
  const text = parameters.toString();
  return text ? `?${text}` : '';
}

export const firstPage: string | undefined = undefined;
export const nextPage = (page: { nextCursor: string | null }) => page.nextCursor ?? undefined;

export const tenantsQuery = (search: string) =>
  infiniteQueryOptions({
    queryKey: adminKeys.tenants(search),
    initialPageParam: firstPage,
    getNextPageParam: nextPage,
    queryFn: ({ signal, pageParam }) =>
      apiRequest(`/admin/tenants${queryString({ search, cursor: pageParam })}`, TenantPageSchema, {
        signal,
      }),
  });

export const tenantQuery = (organisationId: string) =>
  queryOptions({
    queryKey: adminKeys.tenant(organisationId),
    queryFn: ({ signal }) =>
      apiRequest(`/admin/tenants/${organisationId}`, TenantDetailSchema, { signal }),
  });

export const plansQuery = queryOptions({
  queryKey: adminKeys.plans,
  queryFn: ({ signal }) => apiRequest('/admin/plans', PlanListSchema, { signal }),
});

export const flagsQuery = (organisationId?: string) =>
  infiniteQueryOptions({
    queryKey: adminKeys.flags(organisationId),
    initialPageParam: firstPage,
    getNextPageParam: nextPage,
    queryFn: ({ signal, pageParam }) =>
      apiRequest(
        `/admin/flags${queryString({ organisationId, cursor: pageParam })}`,
        FlagPageSchema,
        { signal },
      ),
  });

/** Every feature the product knows, with its switch for everyone and for one tenant. */
export const knownFlagsQuery = (organisationId?: string) =>
  queryOptions({
    queryKey: adminKeys.knownFlags(organisationId),
    queryFn: ({ signal }) =>
      apiRequest(`/admin/flags/known${queryString({ organisationId })}`, KnownFlagListSchema, {
        signal,
      }),
  });

export const staffQuery = infiniteQueryOptions({
  queryKey: adminKeys.allStaff,
  initialPageParam: firstPage,
  getNextPageParam: nextPage,
  queryFn: ({ signal, pageParam }) =>
    apiRequest(`/admin/staff${queryString({ cursor: pageParam })}`, StaffPageSchema, { signal }),
});

export const auditQuery = (filters: AuditFilters) =>
  infiniteQueryOptions({
    queryKey: adminKeys.audit(filters),
    initialPageParam: firstPage,
    getNextPageParam: nextPage,
    queryFn: ({ signal, pageParam }) =>
      apiRequest(
        `/admin/audit${queryString({ ...filters, cursor: pageParam })}`,
        AdminAuditPageSchema,
        { signal },
      ),
  });

export const post = <TResponse>(
  path: string,
  schema: Parameters<typeof apiRequest<TResponse>>[1],
  body: unknown,
) => apiRequest(path, schema, { method: 'POST', body });

export const adminChanges = {
  createTenant: (body: unknown) => post('/admin/tenants', CreateTenantResultSchema, body),
  reissueOwnerInvite: (organisationId: string) =>
    post(`/admin/tenants/${organisationId}/reissue-owner-invite`, CreateTenantResultSchema, {
      reason: 'Reissue owner invitation after delivery could not be confirmed',
    }),
  changePlan: (organisationId: string, body: unknown) =>
    post(`/admin/tenants/${organisationId}/plan`, PlanChangeResultSchema, body),
  setCustomPrice: (organisationId: string, body: unknown) =>
    post(`/admin/tenants/${organisationId}/custom-price`, PlanChangeResultSchema, body),
  extendPilot: (organisationId: string, body: unknown) =>
    post(`/admin/tenants/${organisationId}/extend-pilot`, PlanChangeResultSchema, body),
  suspendTenant: (organisationId: string, body: unknown) =>
    post(`/admin/tenants/${organisationId}/suspend`, OrganisationStatusChangeResultSchema, body),
  restoreTenant: (organisationId: string, body: unknown) =>
    post(`/admin/tenants/${organisationId}/restore`, OrganisationStatusChangeResultSchema, body),
  setFlag: (body: unknown) => post('/admin/flags', SetFlagResultSchema, body),
  inviteStaff: (body: unknown) => post('/admin/staff/invite', InviteStaffResultSchema, body),
  changeStaffRoles: (staffId: string, body: unknown) =>
    post(`/admin/staff/${staffId}/roles`, StaffChangeResultSchema, body),
  deactivateStaff: (staffId: string, body: unknown) =>
    post(`/admin/staff/${staffId}/deactivate`, StaffChangeResultSchema, body),
};
