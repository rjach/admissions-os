import { createFileRoute, redirect } from '@tanstack/react-router';

/** The home address opens the person's day. */
export const Route = createFileRoute('/_authed/')({
  beforeLoad: () => {
    // TanStack Router redirects by throwing its redirect object, not an Error.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw redirect({ to: '/today', replace: true });
  },
});
