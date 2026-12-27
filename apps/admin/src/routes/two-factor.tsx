import { createFileRoute } from '@tanstack/react-router';
import { TwoFactorScreen } from '@/screens/two-factor';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/two-factor')({
  head: () => pageHead('Enter your code'),
  component: TwoFactorScreen,
});
