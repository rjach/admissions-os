import { createFileRoute } from '@tanstack/react-router';
import { StaffScreen } from '@/screens/staff';

export const Route = createFileRoute('/_admin/staff')({ component: StaffScreen });
