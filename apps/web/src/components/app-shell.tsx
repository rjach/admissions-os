import { can, type Session } from '@aos/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useRouter } from '@tanstack/react-router';
import { LogOut } from 'lucide-react';
import type { ReactNode } from 'react';
import { OrganisationSwitcher } from '@/components/organisation-switcher';
import { Button } from '@/components/ui/button';
import { LogoMark } from '@/icons';
import { ROLE_LABELS } from '@/lib/roles';
import { signOut } from '@/lib/auth-api';

const NAV_LINK_CLASS =
  'text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 inline-flex h-11 items-center rounded-md px-3 text-sm font-medium outline-none focus-visible:ring-[3px] data-[status=active]:text-foreground';

/** The frame of every signed-in screen: organisation, navigation and sign-out. */
export function AppShell({ session, children }: { session: Session; children: ReactNode }) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const signOutMutation = useMutation({
    mutationFn: signOut,
    onSuccess: async () => {
      // Leave first, then forget: clearing while this screen is mounted would
      // make it refetch with no session. Clearing means the next person on
      // this device sees nothing of this one's data.
      await router.navigate({ to: '/sign-in', replace: true });
      queryClient.clear();
    },
  });

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2">
          <LogoMark aria-hidden="true" className="text-primary size-6" />
          <span className="mr-auto truncate text-sm font-medium">
            {session.organisation.name}
            <span className="text-muted-foreground font-normal">
              {' · '}
              {ROLE_LABELS[session.role]}
            </span>
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => signOutMutation.mutate()}
            disabled={signOutMutation.isPending}
          >
            <LogOut aria-hidden="true" />
            Sign out
          </Button>
        </div>
        <nav aria-label="Main" className="mx-auto flex max-w-3xl flex-wrap items-center gap-1 px-2">
          <Link to="/" className={NAV_LINK_CLASS} activeOptions={{ exact: true }}>
            Home
          </Link>
          {can(session.role, 'member.read') ? (
            <Link to="/team" className={NAV_LINK_CLASS}>
              Team
            </Link>
          ) : null}
          {session.organisations.length > 1 ? <OrganisationSwitcher session={session} /> : null}
        </nav>
        {signOutMutation.isError ? (
          <p role="alert" className="text-destructive mx-auto max-w-3xl px-4 pb-2 text-sm">
            Could not sign out. Check your connection and try again.
          </p>
        ) : null}
      </header>
      <main className="flex-1">{children}</main>
    </div>
  );
}
