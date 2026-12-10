import {
  AppearanceDialog,
  AppFrame,
  CommandMenu,
  ShortcutsDialog,
  Sidebar,
  SidebarBrand,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarItem,
  SidebarSearch,
  SidebarSection,
  UserMenu,
  type CommandAction,
} from '@aos/ui';
import { canAdmin, type AdminAction, type AdminSession } from '@aos/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  Building2,
  CalendarRange,
  DatabaseBackup,
  Flag,
  Plus,
  ReceiptText,
  ScrollText,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { adminAuth } from '@/lib/auth-api';
import { label } from '@/lib/format';

const NAV: { to: string; label: string; icon: ReactNode; action: AdminAction }[] = [
  {
    to: '/tenants',
    label: 'Tenants',
    icon: <Building2 aria-hidden="true" />,
    action: 'tenant.read',
  },
  { to: '/flags', label: 'Feature flags', icon: <Flag aria-hidden="true" />, action: 'flag.read' },
  {
    to: '/data-requests',
    label: 'Data requests',
    icon: <DatabaseBackup aria-hidden="true" />,
    action: 'organisation_data_request.read',
  },
];

const BILLING_NAV: typeof NAV = [
  {
    to: '/invoices',
    label: 'Invoices',
    icon: <ReceiptText aria-hidden="true" />,
    action: 'billing.read',
  },
  {
    to: '/billing/fiscal-years',
    label: 'Fiscal years',
    icon: <CalendarRange aria-hidden="true" />,
    action: 'billing.read',
  },
];

const ACCESS_NAV: typeof NAV = [
  {
    to: '/staff',
    label: 'Admin users',
    icon: <ShieldCheck aria-hidden="true" />,
    action: 'staff.read',
  },
  {
    to: '/audit',
    label: 'Admin audit',
    icon: <ScrollText aria-hidden="true" />,
    action: 'admin_audit.read',
  },
];

/**
 * The frame of every signed-in admin screen. The sidebar hides what the
 * person's roles cannot open; the API refuses it either way.
 */
export function AdminShell({ session, children }: { session: AdminSession; children: ReactNode }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const allowed = (item: { action: AdminAction }) => canAdmin(session.staff.roles, item.action);
  const places = NAV.filter(allowed);
  const billing = BILLING_NAV.filter(allowed);
  const access = ACCESS_NAV.filter(allowed);
  const signOut = useMutation({
    mutationFn: adminAuth.signOut,
    onSuccess: async () => {
      // Leave first, then forget: nothing from this session may show to the next person here.
      await navigate({ to: '/sign-in', replace: true });
      queryClient.clear();
    },
  });

  const goTo: CommandAction[] = [...places, ...billing, ...access].map((item) => ({
    id: item.to,
    label: `Go to ${item.label.toLowerCase()}`,
    icon: item.icon,
    onSelect: () => void navigate({ to: item.to }),
  }));
  const actions: CommandAction[] = [
    ...(canAdmin(session.staff.roles, 'tenant.create')
      ? [
          {
            id: 'create-tenant',
            label: 'Create a tenant',
            icon: <Plus />,
            keywords: ['new', 'consultancy'],
            onSelect: () => void navigate({ to: '/tenants/new' }),
          },
        ]
      : []),
    ...(canAdmin(session.staff.roles, 'staff.manage')
      ? [
          {
            id: 'invite-admin',
            label: 'Invite an admin',
            icon: <UserPlus />,
            keywords: ['staff', 'new'],
            onSelect: () => void navigate({ to: '/staff', search: { invite: true } }),
          },
        ]
      : []),
  ];

  return (
    <AppFrame
      sidebar={
        <Sidebar label="Admin">
          <SidebarHeader>
            <SidebarBrand product="Admin" />
            <SidebarSearch />
          </SidebarHeader>
          <SidebarContent>
            <SidebarSection label="Platform">
              {places.map((item) => (
                <SidebarItem key={item.to} icon={item.icon} label={item.label}>
                  <Link to={item.to} />
                </SidebarItem>
              ))}
            </SidebarSection>
            {billing.length ? (
              <SidebarSection label="Billing">
                {billing.map((item) => (
                  <SidebarItem key={item.to} icon={item.icon} label={item.label}>
                    <Link to={item.to} />
                  </SidebarItem>
                ))}
              </SidebarSection>
            ) : null}
            {access.length ? (
              <SidebarSection label="Access">
                {access.map((item) => (
                  <SidebarItem key={item.to} icon={item.icon} label={item.label}>
                    <Link to={item.to} />
                  </SidebarItem>
                ))}
              </SidebarSection>
            ) : null}
          </SidebarContent>
          <SidebarFooter>
            <UserMenu
              name={session.staff.name}
              detail={session.staff.roles.map(label).join(', ')}
              where="the admin portal"
              onSignOut={() => signOut.mutate()}
              signOutPending={signOut.isPending}
              signOutFailed={signOut.isError}
            />
          </SidebarFooter>
        </Sidebar>
      }
    >
      {children}
      <CommandMenu
        sections={[
          { heading: 'Go to', actions: goTo },
          ...(actions.length ? [{ heading: 'Actions', actions }] : []),
        ]}
      />
      <AppearanceDialog />
      <ShortcutsDialog />
    </AppFrame>
  );
}
