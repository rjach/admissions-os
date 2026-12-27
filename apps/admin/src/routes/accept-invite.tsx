import { createFileRoute, useLocation, useRouter } from '@tanstack/react-router';
import { useLayoutEffect, useState } from 'react';
import { AcceptInviteScreen } from '@/screens/accept-invite';
import { pageHead } from '@/lib/page-title';

const TOKEN_PREFIX = 'token=';

export const Route = createFileRoute('/accept-invite')({
  head: () => pageHead('Join the admin portal'),
  component: AcceptInvite,
});

/** The token travels in the fragment, so it never reaches a server or a log. */
function tokenFromFragment(hash: string): string | null {
  return hash.startsWith(TOKEN_PREFIX) ? hash.slice(TOKEN_PREFIX.length) : null;
}

function AcceptInvite() {
  const router = useRouter();
  const hash = useLocation({ select: (location) => location.hash });
  // Read once: the fragment is cleared below, and later renders must keep the token.
  const [token] = useState(() => tokenFromFragment(hash));

  // Before the first paint, take the token out of the address bar so it is not
  // left in history, a screenshot or a shared screen.
  useLayoutEffect(() => {
    if (hash) router.history.replace(router.state.location.pathname);
  }, [hash, router]);

  return <AcceptInviteScreen token={token} />;
}
