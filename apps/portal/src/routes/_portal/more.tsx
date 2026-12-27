import { createFileRoute } from '@tanstack/react-router';
import { MoreScreen } from '@/screens/more';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_portal/more')({
  head: () => pageHead('nav.more'),
  component: MoreScreen,
});
