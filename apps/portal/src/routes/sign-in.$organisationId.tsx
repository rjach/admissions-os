import { createFileRoute } from '@tanstack/react-router';
import { validateSignInSearch } from '@/lib/sign-in-search';
import { SignInScreen } from '@/screens/sign-in';

export const Route = createFileRoute('/sign-in/$organisationId')({
  validateSearch: validateSignInSearch,
  component: SignIn,
});

function SignIn() {
  const { organisationId } = Route.useParams();
  return <SignInScreen organisationId={organisationId} notice={Route.useSearch()} />;
}
