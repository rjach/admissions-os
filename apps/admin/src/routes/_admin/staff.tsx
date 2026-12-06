import { createFileRoute } from '@tanstack/react-router';
import { StaffScreen } from '@/screens/staff';

export const Route = createFileRoute('/_admin/staff')({
  // `?invite=true` opens the invite dialog: the command menu's "Invite an admin" uses it.
  validateSearch: (search: Record<string, unknown>): { invite?: boolean } =>
    search.invite === true || search.invite === 'true' ? { invite: true } : {},
  component: Staff,
});

function Staff() {
  const { invite } = Route.useSearch();
  return <StaffScreen startInvite={invite === true} />;
}
