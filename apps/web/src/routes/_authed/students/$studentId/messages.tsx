import { createFileRoute } from '@tanstack/react-router';
import { LaterTabState } from '@/components/students/later-tab';

export const Route = createFileRoute('/_authed/students/$studentId/messages')({
  component: () => <LaterTabState tab="messages" />,
});
