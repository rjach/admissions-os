import { createFileRoute } from '@tanstack/react-router';
import { validateSignInSearch } from '@/lib/sign-in-search';
import { SignInScreen } from '@/screens/sign-in';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/sign-in/$organisationId')({
  head: () => pageHead('signIn.email.title'),
  validateSearch: validateSignInSearch,
  component: SignIn,
});

function SignIn() {
  const { organisationId } = Route.useParams();
  return <SignInScreen organisationId={organisationId} notice={Route.useSearch()} />;
}
