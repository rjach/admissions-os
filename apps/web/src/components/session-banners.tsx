import { can, ORGANISATION_SUSPENDED_MESSAGE, type Session } from '@aos/shared';
import { Button, cn, ConfirmDialog, FormMessage } from '@aos/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { CircleAlert, Eye, LogOut } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { SupportContactLinks } from '@/components/support-contact';
import { signOut } from '@/lib/auth-api';
import { formatDateTime } from '@/lib/format';
import { sessionQueryOptions } from '@/lib/session';

/*
  Strips at the top of every signed-in screen that say what kind of session
  this is: an organisation suspended by Admissions OS, or Admissions OS
  support reading with the owner's approval. They stay while the condition
  lasts; the server refuses what they describe either way.
*/

function Banner({
  label,
  tone,
  icon,
  children,
}: {
  label: string;
  tone: 'warning' | 'primary';
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className={cn(
        'text-foreground flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2.5 text-[13px] md:rounded-t-xl print:hidden',
        tone === 'warning' ? 'bg-warning/12' : 'bg-primary-soft',
      )}
    >
      <span
        aria-hidden="true"
        className={cn('[&_svg]:size-4', tone === 'warning' ? 'text-warning' : 'text-primary-ink')}
      >
        {icon}
      </span>
      {children}
    </section>
  );
}

/**
 * After the shared sentence every refusal carries: what is paused for students
 * and what happens to WhatsApp (founder, 10 December 2026).
 */
const SUSPENDED_DETAIL =
  'Students cannot upload or message in their portal. Incoming WhatsApp messages are kept and handled after the account is restored. Messages queued before the suspension wait for someone to send or cancel them.';

/**
 * Says the organisation is suspended. Those who handle billing get Admissions
 * OS support's contact and the billing page; the rest are sent to the owner.
 */
export function SuspendedBanner({ role }: { role: Session['role'] }) {
  const handlesBilling = can(role, 'billing.read');
  return (
    <Banner label="Account suspended" tone="warning" icon={<CircleAlert />}>
      <p className="min-w-0 flex-1 basis-64 leading-snug">
        {`${ORGANISATION_SUSPENDED_MESSAGE} ${SUSPENDED_DETAIL}`}
        {handlesBilling ? (
          <>
            {' '}
            To restore the account, contact Admissions OS support at <SupportContactLinks />.
          </>
        ) : null}
      </p>
      {handlesBilling ? (
        <Link
          to="/settings/billing"
          className="text-primary-ink shrink-0 font-medium underline-offset-4 hover:underline"
        >
          Go to billing
        </Link>
      ) : (
        <p className="shrink-0">Ask your organisation’s owner.</p>
      )}
    </Banner>
  );
}

/** "Ends at 10 Dec 2026, 15:40.": the format the support access list and approval use. */
function endsAtText(accessEndsAt: string): string {
  return `Ends at ${formatDateTime(accessEndsAt)}.`;
}

/**
 * Says this is Admissions OS support's read-only session and when it ends,
 * with sign-out. Signing out ends the session; support needs a new code to
 * come back.
 */
export function SupportBanner({ accessEndsAt }: { accessEndsAt: string }) {
  const [confirming, setConfirming] = useState(false);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const end = useMutation({
    mutationFn: signOut,
    onSuccess: async () => {
      // Leave first, then forget, as the ordinary sign-out does.
      await navigate({ to: '/support/sign-in', replace: true });
      queryClient.clear();
    },
  });
  return (
    <Banner label="Support session" tone="primary" icon={<Eye />}>
      <p className="min-w-0 flex-1 basis-64 leading-snug">
        <span className="font-medium">Admissions OS support session. Read only.</span>{' '}
        {endsAtText(accessEndsAt)}
      </p>
      <Button variant="secondary" size="sm" onClick={() => setConfirming(true)}>
        <LogOut aria-hidden="true" />
        Sign out
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        icon={<LogOut />}
        title="End the support session?"
        description="You will leave this organisation’s records now. To read them again you need a new code from the admin portal, while the owner’s approval lasts."
        confirmLabel="Sign out"
        pendingLabel="Signing out"
        pending={end.isPending}
        onConfirm={() => end.mutate()}
      >
        {end.isError ? (
          <FormMessage>Could not sign out. Check your connection and try again.</FormMessage>
        ) : null}
      </ConfirmDialog>
    </Banner>
  );
}

/**
 * The banners this session needs, if any. Read from the session query, not
 * only the route's copy, so a suspension that lands while a screen is open
 * shows as soon as the session is read again (after a refused change, or when
 * the person comes back to the tab).
 */
export function SessionBanners({ session }: { session: Session }) {
  const { data: current } = useQuery(sessionQueryOptions);
  const shown = current ?? session;
  return (
    <>
      {shown.support ? <SupportBanner accessEndsAt={shown.support.accessEndsAt} /> : null}
      {shown.organisationStatus === 'suspended' ? <SuspendedBanner role={shown.role} /> : null}
    </>
  );
}
