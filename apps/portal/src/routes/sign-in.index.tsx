import { createFileRoute, redirect } from '@tanstack/react-router';
import { validateSignInSearch } from '@/lib/sign-in-search';
import { rememberedOrganisation } from '@/lib/sign-in-place';
import { NoSignInLinkScreen } from '@/screens/sign-in';
import { pageHead } from '@/lib/page-title';

/** Sign-in without an organisation: back to the organisation this tab knows, if any. */
export const Route = createFileRoute('/sign-in/')({
  head: () => pageHead('signIn.email.title'),
  validateSearch: validateSignInSearch,
  beforeLoad: ({ search }) => {
    const organisationId = rememberedOrganisation();
    if (organisationId) {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- the router's redirect is thrown by design
      throw redirect({
        to: '/sign-in/$organisationId',
        params: { organisationId },
        search,
        replace: true,
      });
    }
  },
  component: NoLink,
});

function NoLink() {
  return <NoSignInLinkScreen notice={Route.useSearch()} />;
}
