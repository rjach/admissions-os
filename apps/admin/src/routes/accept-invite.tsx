import { createFileRoute, useLocation } from '@tanstack/react-router';
import { AcceptInviteScreen } from '@/screens/accept-invite';

const TOKEN_PREFIX = 'token=';

export const Route = createFileRoute('/accept-invite')({ component: AcceptInvite });

/** The token travels in the fragment, so it never reaches a server or a log. */
function AcceptInvite() {
  const hash = useLocation({ select: (location) => location.hash });
  const token = hash.startsWith(TOKEN_PREFIX) ? hash.slice(TOKEN_PREFIX.length) : null;
  return <AcceptInviteScreen token={token} />;
}
