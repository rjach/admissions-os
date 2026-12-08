import { Button } from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { PortalPage, PortalSection } from '@/components/portal-page';
import { NoRecordsState } from '@/components/states';
import { t } from '@/i18n/t';
import { sponsorListQuery } from '@/lib/portal-api';

/**
 * `/sponsor-list`: what to collect from the bank and the ward office, grouped
 * by where it comes from, to print or show on the phone.
 */
export function SponsorListScreen() {
  const { data: list } = useSuspenseQuery(sponsorListQuery);
  const groups = list.groups.filter((group) => group.items.length > 0);

  return (
    <PortalPage
      title={t('sponsorList.title')}
      description={t('sponsorList.description')}
      actions={
        groups.length > 0 ? (
          <Button variant="secondary" size="sm" onClick={() => window.print()}>
            <Printer aria-hidden="true" />
            {t('action.print')}
          </Button>
        ) : undefined
      }
    >
      <p className="text-muted-foreground text-[13px]">{t('sponsorList.languageNote')}</p>
      {groups.length === 0 ? (
        <NoRecordsState
          title={t('sponsorList.empty.title')}
          description={t('sponsorList.empty.description')}
        />
      ) : (
        groups.map((group) => (
          <PortalSection key={group.issuer} title={t(`sponsorList.issuer.${group.issuer}`)}>
            <ul className="divide-y">
              {group.items.map((item) => (
                <li key={item.id} className="grid gap-1 px-4 py-3 break-inside-avoid">
                  <p className="text-sm font-medium">{item.name}</p>
                  <p className="text-muted-foreground text-[13px]">
                    {t('sponsorList.issuedBy', { issuer: item.issuedBy })}
                  </p>
                  {item.notes ? <p className="text-[13px] leading-snug">{item.notes}</p> : null}
                </li>
              ))}
            </ul>
          </PortalSection>
        ))
      )}
    </PortalPage>
  );
}
