import { createFileRoute, redirect } from '@tanstack/react-router';

/** The team screen moved under settings (docs/02-product-map.md). Old links still arrive. */
export const Route = createFileRoute('/_authed/team')({
  beforeLoad: () => {
    // TanStack Router redirects by throwing its redirect object, not an Error.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw redirect({ to: '/settings/team', replace: true });
  },
});
