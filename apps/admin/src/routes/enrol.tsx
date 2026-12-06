import { createFileRoute } from '@tanstack/react-router';
import { EnrolScreen } from '@/screens/enrol';

export const Route = createFileRoute('/enrol')({ component: EnrolScreen });
