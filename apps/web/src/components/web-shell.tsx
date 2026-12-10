import {
  AppearanceDialog,
  AppFrame,
  Badge,
  CommandMenu,
  ShortcutsDialog,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarItem,
  SidebarSearch,
  SidebarSection,
  toast,
  UserMenu,
  WorkspaceSwitcher,
  type CommandAction,
} from '@aos/ui';
import { can, type Action, type Session } from '@aos/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import {
  Building2,
  CalendarCheck,
  ChartColumn,
  Contact,
  CreditCard,
  DatabaseBackup,
  FileBadge,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Landmark,
  ListChecks,
  LockKeyhole,
  MapPin,
  MessageCircle,
  MessageSquareWarning,
  MessagesSquare,
  Receipt,
  ScrollText,
  SearchCheck,
  ShieldCheck,
  ShieldUser,
  SquareKanban,
  Stamp,
  UserRoundCheck,
  Users,
  Wrench,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { SessionBanners } from '@/components/session-banners';
import { signOut, switchOrganisation } from '@/lib/auth-api';
import { ROLE_LABELS } from '@/lib/roles';
import { restrictionOf } from '@/lib/restricted-errors';

type Place =
  | '/today'
  | '/dashboard'
  | '/leads'
  | '/inbox'
  | '/students'
  | '/applications'
  | '/visa'
  | '/fees'
  | '/providers'
  | '/review'
  | '/tasks'
  | '/templates'
  | '/compliance'
  | '/compliance/licences'
  | '/compliance/staff'
  | '/compliance/grievances'
  | '/compliance/reports'
  | '/compliance/data-requests'
  | '/compliance/audit'
  | '/tools'
  | '/settings/organisation'
  | '/settings/branches'
  | '/settings/team'
  | '/settings/whatsapp'
  | '/settings/security'
  | '/settings/billing'
  | '/settings/data';

interface NavItem {
  to: Place;
  label: string;
  icon: ReactNode;
  /** The action the API checks for this screen. Hiding is for display; the API refuses either way. */
  action: Action;
}

const WORK: NavItem[] = [
  {
    to: '/today',
    label: 'Today',
    icon: <CalendarCheck aria-hidden="true" />,
    action: 'today.read',
  },
  {
    to: '/dashboard',
    label: 'Dashboard',
    icon: <ChartColumn aria-hidden="true" />,
    action: 'dashboard.read',
  },
  { to: '/leads', label: 'Leads', icon: <Contact aria-hidden="true" />, action: 'lead.read' },
  {
    to: '/inbox',
    label: 'Inbox',
    icon: <MessagesSquare aria-hidden="true" />,
    action: 'inbox.read',
  },
  {
    to: '/students',
    label: 'Students',
    icon: <GraduationCap aria-hidden="true" />,
    action: 'student.read',
  },
  {
    to: '/applications',
    label: 'Applications',
    icon: <SquareKanban aria-hidden="true" />,
    action: 'application.read',
  },
  {
    to: '/visa',
    label: 'Visa',
    icon: <Stamp aria-hidden="true" />,
    action: 'visa.read',
  },
  {
    to: '/fees',
    label: 'Fees',
    icon: <Receipt aria-hidden="true" />,
    // Counsellors read fees on the student record only; the place is for the roles
    // that issue invoices (owner, branch manager, finance).
    action: 'invoice.issue',
  },
  {
    to: '/providers',
    label: 'Providers',
    icon: <Landmark aria-hidden="true" />,
    action: 'provider.read',
  },
  {
    to: '/review',
    label: 'Review',
    icon: <SearchCheck aria-hidden="true" />,
    action: 'review.read',
  },
  { to: '/tasks', label: 'Tasks', icon: <ListChecks aria-hidden="true" />, action: 'task.read' },
  {
    to: '/templates',
    label: 'Templates',
    icon: <FileText aria-hidden="true" />,
    action: 'template.read',
  },
  { to: '/tools', label: 'Tools', icon: <Wrench aria-hidden="true" />, action: 'tool.read' },
];

/** The compliance hub (Release 1, area 7). Anyone sees Grievances: front desk takes complaints. */
const COMPLIANCE: NavItem[] = [
  {
    to: '/compliance',
    label: 'Status',
    icon: <ShieldCheck aria-hidden="true" />,
    action: 'compliance.read',
  },
  {
    to: '/compliance/licences',
    label: 'Licences',
    icon: <FileBadge aria-hidden="true" />,
    action: 'compliance.read',
  },
  {
    to: '/compliance/staff',
    label: 'Staff register',
    icon: <UserRoundCheck aria-hidden="true" />,
    action: 'staff_register.read',
  },
  {
    to: '/compliance/grievances',
    label: 'Grievances',
    icon: <MessageSquareWarning aria-hidden="true" />,
    action: 'grievance.work_assigned',
  },
  {
    to: '/compliance/reports',
    label: 'Reports',
    icon: <FileSpreadsheet aria-hidden="true" />,
    action: 'compliance_report.manage',
  },
  {
    to: '/compliance/data-requests',
    label: 'Data requests',
    icon: <ShieldUser aria-hidden="true" />,
    action: 'data_request.manage',
  },
  {
    to: '/compliance/audit',
    label: 'Audit log',
    icon: <ScrollText aria-hidden="true" />,
    action: 'audit.read',
  },
];

const SETTINGS: NavItem[] = [
  {
    to: '/settings/organisation',
    label: 'Organisation',
    icon: <Building2 aria-hidden="true" />,
    action: 'organisation.read',
  },
  {
    to: '/settings/branches',
    label: 'Branches',
    icon: <MapPin aria-hidden="true" />,
    action: 'branch.read',
  },
  {
    to: '/settings/team',
    label: 'Team',
    icon: <Users aria-hidden="true" />,
    action: 'member.read',
  },
  {
    to: '/settings/whatsapp',
    label: 'WhatsApp',
    icon: <MessageCircle aria-hidden="true" />,
    action: 'whatsapp.read',
  },
  {
    to: '/settings/security',
    label: 'Security',
    icon: <LockKeyhole aria-hidden="true" />,
    action: 'security_settings.read',
  },
  {
    to: '/settings/billing',
    label: 'Billing',
    icon: <CreditCard aria-hidden="true" />,
    action: 'billing.read',
  },
  {
    to: '/settings/data',
    label: 'Data',
    icon: <DatabaseBackup aria-hidden="true" />,
    // Managers read the retention schedule there; the export and deletion parts are the owner's.
    action: 'retention.read',
  },
];

/** Whole phrases, so each can be translated as one. */
function waitingSupportText(count: number): string {
  return count === 1 ? '1 support request waiting' : `${String(count)} support requests waiting`;
}

/**
 * The owner's count of support requests waiting for a decision, beside
 * Security, where they are decided. The number is shown; the words are read
 * out, so neither colour nor a bare number carries the meaning alone.
 */
function navBadges(session: Session): Partial<Record<Place, ReactNode>> {
  const waiting = session.waitingSupportRequests ?? 0;
  if (waiting === 0) return {};
  return {
    '/settings/security': (
      <Badge tone="warning">
        <span aria-hidden="true">{waiting}</span>
        {/* Read after the label as "Security, 2 support requests waiting". */}
        <span className="sr-only">, {waitingSupportText(waiting)}</span>
      </Badge>
    ),
  };
}

function NavSection({
  label,
  items,
  badges = {},
}: {
  label: string;
  items: NavItem[];
  badges?: Partial<Record<Place, ReactNode>>;
}) {
  if (items.length === 0) return null;
  return (
    <SidebarSection label={label}>
      {items.map((item) => (
        <SidebarItem key={item.to} icon={item.icon} label={item.label} badge={badges[item.to]}>
          <Link to={item.to} />
        </SidebarItem>
      ))}
    </SidebarSection>
  );
}

/**
 * Switches the active organisation for a person who belongs to more than one.
 * Every cached answer belonged to the old organisation, so the cache is
 * cleared before anything of the new one loads.
 */
function useOrganisationSwitch() {
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: switchOrganisation,
    onSuccess: async () => {
      queryClient.clear();
      await router.navigate({ to: '/today' });
      await router.invalidate();
    },
    onError: (error) => {
      // A suspension or a support session already has its own toast.
      if (!restrictionOf(error)) toast.error('Could not switch organisation. Try again.');
    },
  });
}

function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: signOut,
    onSuccess: async () => {
      // Leave first, then forget: clearing while this screen is mounted would
      // make it refetch with no session. Clearing means the next person on
      // this device sees nothing of this one's data.
      await navigate({ to: '/sign-in', replace: true });
      queryClient.clear();
    },
  });
}

/** The frame of every signed-in screen: organisation, navigation, the person and their preferences. */
export function WebShell({ session, children }: { session: Session; children: ReactNode }) {
  const navigate = useNavigate();
  const switcher = useOrganisationSwitch();
  const signOutMutation = useSignOut();
  const allowed = (item: NavItem) => can(session.role, item.action);
  const work = WORK.filter(allowed);
  const compliance = COMPLIANCE.filter(allowed);
  const settings = SETTINGS.filter(allowed);
  const goTo: CommandAction[] = [...work, ...compliance, ...settings].map((item) => ({
    id: item.to,
    label: `Go to ${item.label.toLowerCase()}`,
    icon: item.icon,
    onSelect: () => void navigate({ to: item.to }),
  }));

  return (
    <AppFrame
      sidebar={
        <Sidebar label="Workspace">
          <SidebarHeader>
            <WorkspaceSwitcher
              current={session.organisation}
              workspaces={session.organisations}
              detail={ROLE_LABELS[session.role]}
              onSwitch={(organisationId) => switcher.mutate(organisationId)}
              switchingTo={switcher.isPending ? switcher.variables : null}
            />
            <SidebarSearch />
          </SidebarHeader>
          <SidebarContent>
            <NavSection label="Workspace" items={work} />
            <NavSection label="Compliance" items={compliance} />
            <NavSection label="Settings" items={settings} badges={navBadges(session)} />
          </SidebarContent>
          <SidebarFooter>
            <UserMenu
              name={session.user.name}
              detail={session.user.email}
              where={session.organisation.name}
              onSignOut={() => signOutMutation.mutate()}
              signOutPending={signOutMutation.isPending}
              signOutFailed={signOutMutation.isError}
            />
          </SidebarFooter>
        </Sidebar>
      }
    >
      <SessionBanners session={session} />
      {children}
      <CommandMenu sections={[{ heading: 'Go to', actions: goTo }]} />
      <AppearanceDialog />
      <ShortcutsDialog />
    </AppFrame>
  );
}
