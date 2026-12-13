import { createFileRoute } from '@tanstack/react-router';
import { InviteScreen } from '@/screens/invite';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/invite')({
  head: () => pageHead('invite.start.title'),
  component: InviteScreen,
});
