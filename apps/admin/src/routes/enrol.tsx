import { createFileRoute } from '@tanstack/react-router';
import { EnrolScreen } from '@/screens/enrol';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/enrol')({
  head: () => pageHead('Set up two-factor'),
  component: EnrolScreen,
});
