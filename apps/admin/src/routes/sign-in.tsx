import { createFileRoute } from '@tanstack/react-router';
import { SignInScreen } from '@/screens/sign-in';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/sign-in')({
  head: () => pageHead('Sign in'),
  component: SignInScreen,
});
