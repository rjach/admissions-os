import type { ChecklistItemStatus } from '@aos/shared';
import { Badge } from '@aos/ui';
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { PortalPage } from '@/components/portal-page';
import { NoRecordsState } from '@/components/states';
import { UploadControl } from '@/components/upload-control';
import { t } from '@/i18n/t';
import { documentsQuery, portalKeys } from '@/lib/portal-api';

type Tone = 'neutral' | 'primary' | 'success' | 'warning';

const STATUS_TONES: Record<ChecklistItemStatus, Tone> = {
  missing: 'neutral',
  uploaded: 'primary',
  in_review: 'primary',
  approved: 'success',
  returned: 'warning',
  not_applicable: 'neutral',
};

/**
 * `/documents`: the student's checklist. Each item says why it is needed, its
 * status, the reviewer's reason when it came back, and takes an upload while
 * the student may send one.
 */
export function DocumentsScreen() {
  const queryClient = useQueryClient();
  const { data: checklist } = useSuspenseQuery(documentsQuery);
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: portalKeys.documents }),
      queryClient.invalidateQueries({ queryKey: portalKeys.home }),
    ]);

  return (
    <PortalPage title={t('documents.title')} description={t('documents.description')}>
      {checklist.items.length === 0 ? (
        <NoRecordsState
          title={t('documents.empty.title')}
          description={t('documents.empty.description')}
        />
      ) : (
        <ul className="bg-card shadow-raised divide-y rounded-lg">
          {checklist.items.map((item) => (
            <li key={item.id} className="grid gap-3 px-4 py-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="min-w-0 text-sm leading-snug font-semibold break-words">
                  {item.name}
                </h2>
                <Badge tone={STATUS_TONES[item.status]} dot>
                  {t(`documents.status.${item.status}`)}
                </Badge>
              </div>
              {item.returnReason ? (
                <p className="border-warning/30 bg-warning/[0.08] rounded-md border px-3 py-2 text-[13px] leading-snug">
                  {t('documents.returned', { reason: item.returnReason })}
                </p>
              ) : null}
              {item.why.length > 0 ? (
                <div className="grid gap-1">
                  <h3 className="text-muted-foreground text-xs font-medium">
                    {t('documents.why')}
                  </h3>
                  <ul className="text-muted-foreground grid list-disc gap-0.5 pl-5 text-[13px] leading-snug">
                    {item.why.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {item.uploadAllowed ? (
                <UploadControl checklistItemId={item.id} name={item.name} onUploaded={refresh} />
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </PortalPage>
  );
}
