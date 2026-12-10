import { createFileRoute, redirect } from '@tanstack/react-router';

/** The bare address opens the home page, which asks for sign-in when needed. */
export const Route = createFileRoute('/')({
  beforeLoad: () => {
    // TanStack Router redirects by throwing its redirect object, not an Error.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw redirect({ to: '/home', replace: true });
  },
});
