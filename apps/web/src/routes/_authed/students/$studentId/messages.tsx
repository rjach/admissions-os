import { can } from '@aos/shared';
import { createFileRoute } from '@tanstack/react-router';
import { StudentMessages } from '@/components/portal/student-messages';
import { NoAccessState } from '@/components/states';
import { pageHead } from '@/lib/page-title';

/**
 * Messages: the conversation with the student through the portal (area 8).
 * No loader on purpose: reading the thread marks the student's messages as
 * read, and a loader also runs when a person only hovers over the tab.
 */
export const Route = createFileRoute('/_authed/students/$studentId/messages')({
  head: () => pageHead('Messages', 'Student'),
  component: StudentMessagesTab,
});

function StudentMessagesTab() {
  const { studentId } = Route.useParams();
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'portal.message')) return <NoAccessState />;
  return <StudentMessages studentId={studentId} />;
}
