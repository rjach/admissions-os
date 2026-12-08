import type { PortalNextStep } from '@aos/shared';
import { buttonVariants, Progress } from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { MessageItem } from '@/components/message-item';
import { PortalPage, PortalSection } from '@/components/portal-page';
import { AllDoneState, NoRecordsState } from '@/components/states';
import { t } from '@/i18n/t';
import { meQuery } from '@/lib/me-query';
import { homeQuery } from '@/lib/portal-api';

/** The page that resolves each next step. */
const STEP_PLACE: Record<
  PortalNextStep,
  '/consent' | '/agreement' | '/documents' | '/payments' | '/help'
> = {
  give_consent: '/consent',
  renew_consent: '/consent',
  sign_agreement: '/agreement',
  upload_documents: '/documents',
  replace_returned_documents: '/documents',
  pay_invoices: '/payments',
  read_messages: '/help',
};

function stepText(kind: PortalNextStep, count: number): string {
  switch (kind) {
    case 'give_consent':
      return t('home.step.give_consent');
    case 'renew_consent':
      return t('home.step.renew_consent');
    case 'sign_agreement':
      return t('home.step.sign_agreement');
    case 'upload_documents':
      return t('home.step.upload_documents', { count });
    case 'replace_returned_documents':
      return t('home.step.replace_returned_documents', { count });
    case 'pay_invoices':
      return t('home.step.pay_invoices', { count });
    case 'read_messages':
      return t('home.step.read_messages', { count });
  }
}

/** `/home`: what to do next, how far the file has got, and the counsellor's latest messages. */
export function HomeScreen() {
  const { data: me } = useSuspenseQuery(meQuery);
  const { data: home } = useSuspenseQuery(homeQuery);
  const stageName = t(`stage.student.${home.stage.current}`);

  return (
    <PortalPage
      title={t('home.title', { name: me.firstName })}
      description={t('home.description', { organisation: me.organisationName })}
    >
      <PortalSection title={t('home.nextSteps')} card={home.nextSteps.length > 0}>
        {home.nextSteps.length === 0 ? (
          <AllDoneState
            title={t('home.nextSteps.empty.title')}
            description={t('home.nextSteps.empty.description')}
          />
        ) : (
          <ul className="divide-y">
            {home.nextSteps.map((step) => (
              <li key={step.kind}>
                <Link
                  to={STEP_PLACE[step.kind]}
                  className="hover:bg-accent/60 focus-visible:ring-ring/40 flex min-h-12 items-center gap-3 px-4 py-3 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-inset"
                >
                  <span className="flex-1">{stepText(step.kind, step.count)}</span>
                  <ChevronRight aria-hidden="true" className="text-muted-foreground size-4" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </PortalSection>

      <PortalSection title={t('home.progress')}>
        <div className="grid gap-3 p-4">
          {home.stage.step === null ? (
            <p className="text-sm font-medium">{t('home.progress.closed', { stage: stageName })}</p>
          ) : (
            <>
              <p className="text-sm font-medium">
                {t('home.progress.step', {
                  step: home.stage.step,
                  of: home.stage.of,
                  stage: stageName,
                })}
              </p>
              <Progress
                value={home.stage.step}
                max={home.stage.of}
                label={t('home.progress.step', {
                  step: home.stage.step,
                  of: home.stage.of,
                  stage: stageName,
                })}
              />
            </>
          )}
          <p className="text-muted-foreground text-[13px]">
            {home.counsellorName
              ? t('home.counsellor', { name: home.counsellorName })
              : t('home.counsellor.none')}
          </p>
        </div>
      </PortalSection>

      <PortalSection title={t('home.messages')} card={false}>
        {home.latestMessages.length === 0 ? (
          <NoRecordsState
            title={t('home.messages.empty.title')}
            description={t('home.messages.empty.description')}
          />
        ) : (
          <div className="grid gap-3">
            <ul className="grid gap-2">
              {home.latestMessages.map((message) => (
                <MessageItem key={message.id} message={message} />
              ))}
            </ul>
            <Link
              to="/help"
              className={buttonVariants({ variant: 'secondary', className: 'justify-self-start' })}
            >
              {t('home.messages.open')}
            </Link>
          </div>
        )}
      </PortalSection>
    </PortalPage>
  );
}
