import { EmptyState } from '@aos/ui';
import { createFileRoute } from '@tanstack/react-router';
import { NoRecordsIllustration } from '@/illustrations';

/** The pane beside the list before a conversation is chosen. Hidden on a phone. */
export const Route = createFileRoute('/_authed/inbox/')({
  component: ChooseConversation,
});

function ChooseConversation() {
  return (
    <EmptyState
      illustration={NoRecordsIllustration}
      title="Choose a conversation"
      description="Its messages, notes and reply box open here."
    />
  );
}
