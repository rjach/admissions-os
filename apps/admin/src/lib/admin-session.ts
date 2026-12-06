import { canAdmin, type AdminAction, type AdminSession } from '@aos/shared';
import { useRouteContext } from '@tanstack/react-router';

/** The signed-in admin, from the layout route that loaded it. */
export function useAdminSession(): AdminSession {
  return useRouteContext({ from: '/_admin', select: (context) => context.session });
}

/** Whether the signed-in admin may do this. The API decides again on every request. */
export function useCanAdmin(action: AdminAction): boolean {
  return canAdmin(useAdminSession().staff.roles, action);
}
