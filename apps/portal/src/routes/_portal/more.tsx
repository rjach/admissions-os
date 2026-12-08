import { createFileRoute } from '@tanstack/react-router';
import { MoreScreen } from '@/screens/more';

export const Route = createFileRoute('/_portal/more')({ component: MoreScreen });
