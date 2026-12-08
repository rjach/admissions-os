import { PREFERRED_LANGUAGES } from '@aos/shared';
import { Button, ConfirmDialog, FormMessage } from '@aos/ui';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Check, ChevronRight, Copy, LogOut } from 'lucide-react';
import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { PortalPage, PortalSection } from '@/components/portal-page';
import { MORE_PLACES } from '@/components/portal-shell';
import { t } from '@/i18n/t';
import { meQuery } from '@/lib/me-query';
import { portalAuth, portalChanges, portalKeys } from '@/lib/portal-api';

type Language = (typeof PREFERRED_LANGUAGES)[number];

/**
 * `/more`: on a phone, the places that do not fit the tab bar; on every
 * screen, the student's sign-in link, the language choice and signing out.
 */
export function MoreScreen() {
  return (
    <PortalPage title={t('settings.more.title')}>
      <nav aria-label={t('nav.label')} className="md:hidden">
        <ul className="bg-card shadow-raised divide-y rounded-lg">
          {MORE_PLACES.map((place) => (
            <li key={place.to}>
              <Link
                to={place.to}
                className="hover:bg-accent/60 focus-visible:ring-ring/40 flex min-h-12 items-center gap-3 px-4 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-inset [&_svg]:size-4"
              >
                <place.icon aria-hidden="true" className="text-muted-foreground" />
                <span className="flex-1">{t(place.label)}</span>
                <ChevronRight aria-hidden="true" className="text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <SignInLink />
      <LanguageChoice />
      <SignOut />
    </PortalPage>
  );
}

type CopyState = 'idle' | 'copied' | 'failed';

/**
 * The student's own way back in after signing out. Not a secret: each
 * sign-in needs a new code from their email.
 */
function SignInLink() {
  const { data: me } = useSuspenseQuery(meQuery);
  const [copyState, setCopyState] = useState<CopyState>('idle');
  // The API sends only the path when it has no portal origin configured.
  const link = new URL(me.signInUrl, window.location.origin).href;

  function copy() {
    void navigator.clipboard.writeText(link).then(
      () => setCopyState('copied'),
      () => setCopyState('failed'),
    );
  }

  return (
    <PortalSection
      title={t('settings.signInLink.title')}
      description={t('settings.signInLink.description')}
    >
      <div className="grid grid-cols-1 gap-3 p-4">
        <div className="bg-muted flex min-w-0 items-center gap-2 rounded-md p-1 pl-3">
          <code className="text-muted-foreground min-w-0 flex-1 truncate font-mono text-xs">
            {link}
          </code>
          <Button
            size="sm"
            variant={copyState === 'copied' ? 'secondary' : 'default'}
            onClick={copy}
          >
            {copyState === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copyState === 'copied'
              ? t('settings.signInLink.copied')
              : t('settings.signInLink.copy')}
          </Button>
        </div>
        {copyState === 'failed' ? (
          <FormMessage>{t('settings.signInLink.copyFailed')}</FormMessage>
        ) : null}
      </div>
    </PortalSection>
  );
}

function LanguageChoice() {
  const queryClient = useQueryClient();
  const { data: me } = useSuspenseQuery(meQuery);
  const change = useMutation({
    mutationFn: portalChanges.changeLanguage,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: portalKeys.me }),
        queryClient.invalidateQueries({ queryKey: portalKeys.profile }),
      ]),
  });
  return (
    <PortalSection
      title={t('settings.language.title')}
      description={t('settings.language.description')}
    >
      <div className="grid gap-3 p-4">
        <div
          role="group"
          aria-label={t('settings.language.title')}
          className="flex flex-wrap gap-2"
        >
          {PREFERRED_LANGUAGES.map((language: Language) => (
            <Button
              key={language}
              variant={me.preferredLanguage === language ? 'default' : 'secondary'}
              aria-pressed={me.preferredLanguage === language}
              pending={change.isPending && change.variables === language}
              onClick={() => change.mutate(language)}
            >
              {t(`language.${language}`)}
            </Button>
          ))}
        </div>
        {me.preferredLanguage === 'ne' ? (
          <p className="text-muted-foreground text-[13px]">{t('language.reviewNote')}</p>
        ) : null}
        {change.isSuccess ? (
          <FormMessage tone="success">{t('settings.language.saved')}</FormMessage>
        ) : null}
        <FormError error={change.error} />
      </div>
    </PortalSection>
  );
}

function SignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [confirming, setConfirming] = useState(false);
  const signOut = useMutation({
    mutationFn: portalAuth.signOut,
    onSuccess: async () => {
      // Leave first, then forget, so the page does not ask again with no session.
      await navigate({ to: '/sign-in', search: { signedOut: true }, replace: true });
      queryClient.clear();
    },
  });
  return (
    <>
      <Button
        variant="secondary"
        size="lg"
        className="w-full sm:w-auto"
        onClick={() => setConfirming(true)}
      >
        <LogOut aria-hidden="true" />
        {t('signOut.action')}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        icon={<LogOut />}
        title={t('signOut.title')}
        description={t('signOut.description')}
        confirmLabel={t('signOut.action')}
        pendingLabel={t('signOut.pending')}
        cancelLabel={t('action.cancel')}
        pending={signOut.isPending}
        onConfirm={() => signOut.mutate()}
      >
        {signOut.isError ? <FormMessage>{t('signOut.failed')}</FormMessage> : null}
      </ConfirmDialog>
    </>
  );
}
