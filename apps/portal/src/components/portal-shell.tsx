import { cn, InstallPrompt, LogoMark, SkipLink, type InstallPromptText } from '@aos/ui';
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  CircleUserRound,
  CreditCard,
  FileSignature,
  FileText,
  GraduationCap,
  House,
  Landmark,
  Menu,
  MessageSquare,
  Settings,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { t, type PlainKey } from '@/i18n/t';
import { meQuery } from '@/lib/me-query';
import { useIdleSignOut } from '@/lib/use-idle-sign-out';

interface Place {
  to:
    | '/home'
    | '/documents'
    | '/help'
    | '/more'
    | '/profile'
    | '/applications'
    | '/agreement'
    | '/payments'
    | '/sponsor-list'
    | '/privacy';
  label: PlainKey;
  icon: LucideIcon;
}

/** The phone's tab bar: the three places used most, and the rest under More. */
const TABS: readonly Place[] = [
  { to: '/home', label: 'nav.home', icon: House },
  { to: '/documents', label: 'nav.documents', icon: FileText },
  { to: '/help', label: 'nav.help', icon: MessageSquare },
  { to: '/more', label: 'nav.more', icon: Menu },
];

/** Every other place, listed on the More page and in the side list on a wider screen. */
export const MORE_PLACES: readonly Place[] = [
  { to: '/profile', label: 'nav.profile', icon: CircleUserRound },
  { to: '/applications', label: 'nav.applications', icon: GraduationCap },
  { to: '/agreement', label: 'nav.agreement', icon: FileSignature },
  { to: '/payments', label: 'nav.payments', icon: CreditCard },
  { to: '/sponsor-list', label: 'nav.sponsorList', icon: Landmark },
  { to: '/privacy', label: 'nav.privacy', icon: ShieldCheck },
];

const SIDE_PLACES: readonly Place[] = [
  ...TABS.filter((tab) => tab.to !== '/more'),
  ...MORE_PLACES,
  { to: '/more', label: 'nav.settings', icon: Settings },
];

const sideLinkClass = cn(
  'flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium outline-none',
  'text-sidebar-foreground hover:bg-sidebar-active hover:text-foreground',
  'focus-visible:ring-ring/40 focus-visible:ring-[3px]',
  'aria-[current=page]:bg-sidebar-active aria-[current=page]:text-foreground',
  '[&_svg]:size-4 [&_svg]:shrink-0',
);

const tabLinkClass = cn(
  'flex min-h-14 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium outline-none',
  'text-muted-foreground focus-visible:ring-ring/40 focus-visible:ring-[3px] focus-visible:ring-inset',
  'aria-[current=page]:text-primary-ink',
  '[&_svg]:size-5',
);

/** The install card's words, read when the frame renders. */
function installText(): InstallPromptText {
  return {
    title: t('install.title'),
    description: t('install.description'),
    shareSteps: t('install.shareSteps'),
    install: t('install.action'),
    installing: t('install.pending'),
    notNow: t('install.notNow'),
  };
}

/**
 * The signed-in frame. On a phone: the organisation's name at the top, the
 * page, and a tab bar at the bottom within thumb reach. On a wider screen: a
 * side list of every place. Leaves after a time without activity, and says
 * when the student chose Nepali that the Nepali text is still being reviewed.
 */
export function PortalShell({ children }: { children: ReactNode }) {
  const { data: me } = useSuspenseQuery(meQuery);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  useIdleSignOut(() => {
    void navigate({ to: '/sign-in', search: { ended: true }, replace: true }).then(() =>
      queryClient.clear(),
    );
  });

  return (
    <div className="bg-frame flex min-h-dvh print:bg-transparent">
      <SkipLink>{t('skip.toContent')}</SkipLink>
      <aside className="hidden w-56 shrink-0 flex-col gap-4 p-3 md:flex print:hidden">
        <div className="flex h-10 items-center gap-2 px-1.5">
          <LogoMark />
          <span className="truncate text-sm font-semibold">{me.organisationName}</span>
        </div>
        <nav aria-label={t('nav.label')}>
          <ul className="grid gap-0.5">
            {SIDE_PLACES.map((place) => (
              <li key={place.to}>
                <Link to={place.to} className={sideLinkClass}>
                  <place.icon aria-hidden="true" />
                  {t(place.label)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col md:py-2 md:pr-2 print:p-0">
        <header className="bg-background/90 sticky top-0 z-20 flex h-12 items-center gap-2 border-b px-4 backdrop-blur-md md:hidden print:hidden">
          <LogoMark />
          <span className="truncate text-sm font-semibold">{me.organisationName}</span>
        </header>
        <main
          id="main"
          className="bg-background flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:rounded-xl md:pb-0 md:shadow-[var(--shadow-panel)] print:pb-0 print:shadow-none"
        >
          {me.preferredLanguage === 'ne' ? (
            <p
              role="note"
              className="bg-primary-soft text-primary-ink px-4 py-2 text-[13px] leading-snug md:rounded-t-xl print:hidden"
            >
              {t('language.reviewNote')}
            </p>
          ) : null}
          {children}
        </main>
      </div>
      <nav
        aria-label={t('nav.label')}
        className="bg-background/95 fixed inset-x-0 bottom-0 z-30 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden print:hidden"
      >
        <ul className="flex">
          {TABS.map((tab) => (
            <li key={tab.to} className="flex flex-1">
              <Link to={tab.to} className={tabLinkClass}>
                <tab.icon aria-hidden="true" />
                {t(tab.label)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <InstallPrompt
        text={installText()}
        // Above the tab bar, which sits at the bottom of the screen on a phone.
        className="bottom-[calc(4.5rem+env(safe-area-inset-bottom))] pb-3"
      />
    </div>
  );
}
