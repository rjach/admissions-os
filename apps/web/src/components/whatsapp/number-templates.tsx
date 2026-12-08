import { type ChannelTemplatePage } from '@aos/shared';
import { Badge, EmptyState, ListSkeleton } from '@aos/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ShowMore } from '@/components/record-list';
import { ErrorState } from '@/components/states';
import { TemplateWordingWarning } from '@/components/inbox/template-wording-warning';
import { NoRecordsIllustration } from '@/illustrations';
import {
  TEMPLATE_CATEGORY_LABELS,
  TEMPLATE_STATUS_LABELS,
  templateLanguageName,
} from '@/lib/inbox-labels';
import { channelTemplatesQueryOptions, templateSyncQueryOptions } from '@/lib/whatsapp-api';

type ChannelTemplate = ChannelTemplatePage['items'][number];

function TemplateItem({ template }: { template: ChannelTemplate }) {
  const approved = template.status === 'approved';
  return (
    <li className="grid gap-1.5 py-3 first:pt-0 last:pb-0">
      <p className="flex flex-wrap items-center gap-2">
        <span className="text-foreground font-medium break-all">{template.name}</span>
        <Badge tone={approved ? 'success' : 'neutral'} dot>
          {TEMPLATE_STATUS_LABELS[template.status]}
        </Badge>
      </p>
      <p className="flex flex-wrap gap-x-3 gap-y-0.5">
        <span>{templateLanguageName(template.language)}</span>
        <span>{TEMPLATE_CATEGORY_LABELS[template.category]}</span>
      </p>
      {template.bodyText === null ? (
        <p className="italic">Meta gave no body text for this template.</p>
      ) : (
        <p className="text-foreground leading-relaxed break-words whitespace-pre-wrap">
          {template.bodyText}
        </p>
      )}
      {template.wordingWarning.length > 0 ? (
        <TemplateWordingWarning categories={template.wordingWarning} />
      ) : null}
    </li>
  );
}

/**
 * The templates last fetched from Meta for one connected number. Read again
 * when a sync finishes: the list's key carries the sync's time.
 */
export function NumberTemplates({
  channelAccountId,
  displayNumber,
  canManage,
}: {
  channelAccountId: string;
  displayNumber: string;
  canManage: boolean;
}) {
  // The same query as the sync line above, so this asks the server nothing more.
  const sync = useQuery(templateSyncQueryOptions(channelAccountId));
  const lastSyncedAt = sync.data?.lastSyncedAt ?? null;
  const templates = useInfiniteQuery({
    ...channelTemplatesQueryOptions(channelAccountId, lastSyncedAt),
    enabled: !sync.isPending,
  });
  const items = templates.data?.pages.flatMap((page) => page.items) ?? [];

  if (sync.isPending || templates.isPending) {
    return <ListSkeleton rows={2} label={`Loading the templates of ${displayNumber}`} />;
  }
  if (templates.isError) {
    return <ErrorState error={templates.error} onRetry={() => void templates.refetch()} />;
  }
  if (items.length === 0) {
    return (
      <EmptyState
        illustration={NoRecordsIllustration}
        className="py-6"
        title="No templates yet"
        description={canManage ? 'Fetch them from Meta.' : 'The owner fetches them from Meta.'}
      />
    );
  }
  return (
    <div>
      <ul aria-label={`Templates of ${displayNumber}`} className="divide-y">
        {items.map((template) => (
          <TemplateItem key={template.id} template={template} />
        ))}
      </ul>
      <ShowMore {...templates} failedText="Could not load more templates. Try again." />
    </div>
  );
}
