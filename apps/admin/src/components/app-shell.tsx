import { canAdmin, type AdminAction, type AdminSession } from '@aos/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { LogOut } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { LogoMark } from '@/icons';
import { adminAuth } from '@/lib/auth-api';

const NAV: { to: string; label: string; action: AdminAction }[] = [
  { to: '/tenants', label: 'Tenants', action: 'tenant.read' },
  { to: '/flags', label: 'Feature flags', action: 'flag.read' },
  { to: '/staff', label: 'Admin users', action: 'staff.read' },
  { to: '/audit', label: 'Admin audit', action: 'admin_audit.read' },
];

const NAV_LINK =
  'text-muted-foreground hover:text-foreground flex min-h-11 items-center rounded-md px-3 text-sm focus-visible:outline-2';

/**
 * The frame of every signed-in screen. The navigation hides what the
 * person's roles cannot open; the API refuses it either way.
 */
export function AppShell({ session, children }: { session: AdminSession; children: ReactNode }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const links = NAV.filter((item) => canAdmin(session.staff.roles, item.action));

  async function signOut() {
    await adminAuth.signOut().catch(() => undefined);
    // Nothing from this session may be shown to the next person at this browser.
    queryClient.clear();
    await navigate({ to: '/sign-in' });
  }

  return (
    <div className="min-h-dvh">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2">
          <div className="flex items-center gap-2 font-semibold">
            <LogoMark aria-hidden="true" className="text-primary size-6" />
            <span>Admissions OS admin</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground hidden text-sm sm:inline">
              {session.staff.name}
            </span>
            <Button variant="ghost" onClick={() => void signOut()}>
              <LogOut aria-hidden="true" className="size-4" />
              Sign out
            </Button>
          </div>
        </div>
        <nav aria-label="Admin" className="mx-auto flex max-w-6xl flex-wrap gap-1 px-2 pb-2">
          {links.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={NAV_LINK}
              activeProps={{
                className: 'text-foreground bg-accent font-medium',
                'aria-current': 'page',
              }}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
