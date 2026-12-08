import { createFileRoute } from '@tanstack/react-router';
import { InviteScreen } from '@/screens/invite';

export const Route = createFileRoute('/invite')({ component: InviteScreen });
