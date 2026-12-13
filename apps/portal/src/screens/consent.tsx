import {
  CONSENT_GIVEN_BY_PATH,
  PersonNameSchema,
  type ConsentNotice,
  type GiveConsentBody,
} from '@aos/shared';
import {
  Badge,
  Button,
  buttonVariants,
  Field,
  FormMessage,
  Input,
  Select,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { FormError, failedWith, refusedOn } from '@/components/form-error';
import { PortalPage, PortalSection } from '@/components/portal-page';
import { AllDoneState } from '@/components/states';
import { Tick } from '@/components/tick';
import { t } from '@/i18n/t';
import { meQuery } from '@/lib/me-query';
import { noticeQuery, portalChanges, portalKeys } from '@/lib/portal-api';

type Giver = GiveConsentBody['givenBy'];

const GIVER_OPTIONS: readonly { value: Giver; label: string }[] = [
  { value: 'student', label: t('consent.givenBy.student') },
  { value: 'guardian', label: t('consent.givenBy.guardian') },
];

/**
 * `/consent`: the notice in plain sections, then the student's choices. The
 * service and sending data abroad are separate required ticks; AI reading is
 * optional. A consent to an older notice is asked for again.
 */
export function ConsentScreen() {
  const { data: me } = useSuspenseQuery(meQuery);
  const { data: notice } = useSuspenseQuery(noticeQuery);
  const upToDate = me.consent.current && me.consent.noticeVersion === notice.version;
  const renewing = me.consent.current && !upToDate;

  if (upToDate) {
    return (
      <PortalPage title={t('consent.title')}>
        <AllDoneState
          title={t('consent.given.title')}
          description={t('consent.given.description')}
          action={
            <Link to="/privacy" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              {t('consent.given.privacy')}
            </Link>
          }
        />
        <NoticeText notice={notice} organisationName={me.organisationName} />
      </PortalPage>
    );
  }

  return (
    <PortalPage
      title={renewing ? t('consent.renew.title') : t('consent.title')}
      description={renewing ? t('consent.renew.description') : t('consent.description')}
    >
      <NoticeText notice={notice} organisationName={me.organisationName} />
      <ConsentForm noticeVersion={notice.version} />
    </PortalPage>
  );
}

/** The notice, titled with the consultancy's name so the student knows whose notice it is. */
function NoticeText({
  notice,
  organisationName,
}: {
  notice: ConsentNotice;
  organisationName: string;
}) {
  const title = organisationName
    ? t('consent.notice.title', { organisation: organisationName })
    : notice.title;
  return (
    <article className="bg-card shadow-raised grid gap-5 rounded-lg p-4 sm:p-6">
      <div className="grid gap-2">
        <h2 className="text-[17px] leading-snug font-semibold">{title}</h2>
        <div className="flex flex-wrap gap-2">
          <Badge>{t('consent.version', { version: notice.version })}</Badge>
        </div>
        <p className="text-muted-foreground text-[13px]">{t('consent.reviewNote')}</p>
      </div>
      {notice.sections.map((section) => (
        <section key={section.heading} className="grid gap-1.5">
          <h3 className="text-sm font-semibold">{section.heading}</h3>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph} className="text-sm leading-relaxed">
              {paragraph}
            </p>
          ))}
        </section>
      ))}
    </article>
  );
}

interface ConsentErrors {
  service?: string;
  abroad?: string;
  givenBy?: string;
  guardianName?: string;
}

function ConsentForm({ noticeVersion }: { noticeVersion: string }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [service, setService] = useState(false);
  const [abroad, setAbroad] = useState(false);
  const [aiReading, setAiReading] = useState(false);
  const [givenBy, setGivenBy] = useState<Giver | ''>('');
  const [guardianName, setGuardianName] = useState('');
  const [errors, setErrors] = useLiveErrors<ConsentErrors>({}, errorsNow, [
    service,
    abroad,
    aiReading,
    givenBy,
    guardianName,
  ]);

  const give = useMutation({
    mutationFn: portalChanges.giveConsent,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: portalKeys.me }),
        queryClient.invalidateQueries({ queryKey: portalKeys.home }),
        queryClient.invalidateQueries({ queryKey: portalKeys.privacy }),
      ]);
      await navigate({ to: '/home' });
    },
    onError: (error) => {
      // A newer notice came in while the student read: show it.
      if (failedWith(error, 'conflict')) {
        void queryClient.invalidateQueries({ queryKey: portalKeys.notice });
      }
    },
  });

  function validate(): ConsentErrors {
    const found: ConsentErrors = {};
    if (!service) found.service = t('consent.required');
    if (!abroad) found.abroad = t('consent.required');
    if (givenBy === '') found.givenBy = t('form.required');
    if (givenBy === 'guardian' && !PersonNameSchema.safeParse(guardianName).success) {
      found.guardianName = t('consent.guardianName.required');
    }
    return found;
  }

  /** The form's checks on what is on screen now. */
  function errorsNow(): ConsentErrors {
    return validate();
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = errorsNow();
    setErrors(found);
    if (Object.keys(found).length > 0 || givenBy === '') return;
    give.mutate({
      noticeVersion,
      servicePurposeAccepted: true,
      crossBorderAccepted: true,
      aiReadingAccepted: aiReading,
      givenBy,
      ...(givenBy === 'guardian' ? { guardianName: guardianName.trim() } : {}),
    });
  }

  return (
    <PortalSection title={t('consent.choices')}>
      <form noValidate onSubmit={submit} className="grid gap-5 p-4 sm:p-6">
        <Tick
          checked={service}
          onChange={setService}
          label={t('consent.service.label')}
          description={t('consent.service.description')}
          error={errors.service}
        />
        <Tick
          checked={abroad}
          onChange={setAbroad}
          label={t('consent.abroad.label')}
          description={t('consent.abroad.description')}
          error={errors.abroad}
        />
        <Tick
          checked={aiReading}
          onChange={setAiReading}
          label={t('consent.ai.label')}
          description={t('consent.ai.description')}
        />
        <Field label={t('consent.givenBy.label')} error={errors.givenBy}>
          <Select
            value={givenBy}
            onChange={setGivenBy}
            options={GIVER_OPTIONS}
            placeholder={t('profile.choose')}
          />
        </Field>
        {givenBy === 'guardian' ? (
          <Field label={t('consent.guardianName.label')} error={errors.guardianName}>
            <Input
              placeholder={t('consent.guardianName.placeholder')}
              autoComplete="off"
              value={guardianName}
              onChange={(event) => setGuardianName(event.target.value)}
            />
          </Field>
        ) : null}
        {failedWith(give.error, 'conflict') ? (
          <FormMessage>{t('consent.stale')}</FormMessage>
        ) : (
          <FormError
            error={give.error}
            message={
              refusedOn(give.error, CONSENT_GIVEN_BY_PATH)
                ? t('consent.guardianRequired')
                : undefined
            }
          />
        )}
        <Button type="submit" size="lg" pending={give.isPending}>
          {give.isPending ? t('consent.submitting') : t('consent.submit')}
        </Button>
      </form>
    </PortalSection>
  );
}
