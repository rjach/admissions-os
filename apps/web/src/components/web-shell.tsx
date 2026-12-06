import {
  AppearanceDialog,
  AppFrame,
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
import { House, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { signOut, switchOrganisation } from '@/lib/auth-api';
import { ROLE_LABELS } from '@/lib/roles';

interface NavItem {
  to: '/' | '/team';
  label: string;
  icon: ReactNode;
  /** The action the API checks for this screen. Hiding is for display; the API refuses either way. */
  action: Action;
}

const NAV: NavItem[] = [
  { to: '/', label: 'Home', icon: <House aria-hidden="true" />, action: 'session.read' },
  { to: '/team', label: 'Team', icon: <Users aria-hidden="true" />, action: 'member.read' },
];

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
      await router.navigate({ to: '/' });
      await router.invalidate();
    },
    onError: () => toast.error('Could not switch organisation. Try again.'),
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
  const places = NAV.filter((item) => can(session.role, item.action));
  const goTo: CommandAction[] = places.map((item) => ({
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
            <SidebarSection label="Workspace">
              {places.map((item) => (
                <SidebarItem key={item.to} icon={item.icon} label={item.label}>
                  <Link to={item.to} activeOptions={{ exact: item.to === '/' }} />
                </SidebarItem>
              ))}
            </SidebarSection>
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
      {children}
      <CommandMenu sections={[{ heading: 'Go to', actions: goTo }]} />
      <AppearanceDialog />
      <ShortcutsDialog />
    </AppFrame>
  );
}
