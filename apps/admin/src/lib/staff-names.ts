import { useInfiniteQuery } from '@tanstack/react-query';
import { staffQuery } from './admin-api';
import { useCanAdmin } from './admin-session';

/**
 * Names for staff IDs, so a history line says who rather than a 24-character ID.
 * Only for admins who may read the staff list; others see "An admin".
 *
 * @returns a lookup from staff ID to name, and the loaded staff for pickers
 */
export function useStaffNames() {
  const canRead = useCanAdmin('staff.read');
  const staff = useInfiniteQuery({ ...staffQuery, enabled: canRead });
  const members = staff.data?.pages.flatMap((page) => page.items) ?? [];
  const names = new Map(members.map((member) => [member.id, member.name]));
  return {
    members,
    loading: staff.isPending && canRead,
    nameOf: (staffId: string) => names.get(staffId) ?? (canRead ? 'A former admin' : 'An admin'),
  };
}
