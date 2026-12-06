import { DashboardSchema, TodaySchema } from '@aos/shared';
import { queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';

export const homeKeys = {
  today: () => ['today'] as const,
  dashboard: () => ['dashboard'] as const,
};

export const todayQueryOptions = queryOptions({
  queryKey: homeKeys.today(),
  queryFn: ({ signal }) => apiRequest('/today', TodaySchema, { signal }),
});

export const dashboardQueryOptions = queryOptions({
  queryKey: homeKeys.dashboard(),
  queryFn: ({ signal }) => apiRequest('/dashboard', DashboardSchema, { signal }),
});
