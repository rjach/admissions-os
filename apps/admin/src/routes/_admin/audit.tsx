import { createFileRoute } from '@tanstack/react-router';
import { AuditScreen } from '@/screens/audit';

export const Route = createFileRoute('/_admin/audit')({ component: AuditScreen });
