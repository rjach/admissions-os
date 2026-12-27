import { canAdmin } from '@aos/shared';
import { createFileRoute } from '@tanstack/react-router';
import { FlagsScreen } from '@/screens/flags';
import { pageHead } from '@/lib/page-title';

const OBJECT_ID = /^[0-9a-f]{24}$/;

export const Route = createFileRoute('/_admin/flags')({
  head: () => pageHead('Feature flags'),
  validateSearch: (search: Record<string, unknown>): { organisationId?: string } =>
    typeof search.organisationId === 'string' && OBJECT_ID.test(search.organisationId)
      ? { organisationId: search.organisationId }
      : {},
  component: Flags,
});

function Flags() {
  const { organisationId } = Route.useSearch();
  const { session } = Route.useRouteContext();
  return (
    <FlagsScreen
      {...(organisationId ? { organisationId } : {})}
      canManage={canAdmin(session.staff.roles, 'flag.manage')}
    />
  );
}
