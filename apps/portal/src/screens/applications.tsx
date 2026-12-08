import { useSuspenseQuery } from '@tanstack/react-query';
import { PortalPage } from '@/components/portal-page';
import { NoRecordsState } from '@/components/states';
import { t } from '@/i18n/t';
import { formatIntake } from '@/lib/format';
import { applicationsQuery } from '@/lib/portal-api';

/** `/applications`: each application's stage and its visa stage, in plain words. */
export function ApplicationsScreen() {
  const { data } = useSuspenseQuery(applicationsQuery);
  return (
    <PortalPage title={t('applications.title')} description={t('applications.description')}>
      {data.items.length === 0 ? (
        <NoRecordsState
          title={t('applications.empty.title')}
          description={t('applications.empty.description')}
        />
      ) : (
        <ul className="bg-card shadow-raised divide-y rounded-lg">
          {data.items.map((application) => (
            <li key={application.id} className="grid gap-2 px-4 py-4">
              <div className="grid gap-0.5">
                <h2 className="text-sm leading-snug font-semibold break-words">
                  {application.courseName}
                </h2>
                <p className="text-muted-foreground text-[13px] break-words">
                  {application.providerName}
                </p>
                <p className="text-muted-foreground text-xs">
                  {t('applications.intake', { intake: formatIntake(application.intake) })}
                </p>
              </div>
              <dl className="grid gap-1 text-[13px]">
                <div className="flex flex-wrap justify-between gap-x-3">
                  <dt className="text-muted-foreground">{t('applications.stage')}</dt>
                  <dd className="font-medium">{t(`stage.application.${application.stage}`)}</dd>
                </div>
                <div className="flex flex-wrap justify-between gap-x-3">
                  <dt className="text-muted-foreground">{t('applications.visa')}</dt>
                  <dd className="font-medium">
                    {application.visaStage
                      ? t(`stage.visa.${application.visaStage}`)
                      : t('applications.visa.none')}
                  </dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </PortalPage>
  );
}
