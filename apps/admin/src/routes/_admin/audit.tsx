import { createFileRoute } from '@tanstack/react-router';
import { AuditScreen } from '@/screens/audit';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_admin/audit')({
  head: () => pageHead('Admin audit'),
  component: AuditScreen,
});
