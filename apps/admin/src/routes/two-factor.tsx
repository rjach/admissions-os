import { createFileRoute } from '@tanstack/react-router';
import { TwoFactorScreen } from '@/screens/two-factor';

export const Route = createFileRoute('/two-factor')({ component: TwoFactorScreen });
