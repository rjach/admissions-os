import { can, type Role, type TemplateKind, type TemplateListItem } from '@aos/shared';
import { Badge, Button, Crumb, ListSkeleton, Page, PageHeader, Switch } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { PackagePlus, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import * as z from 'zod/mini';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { CodeFilter } from '@/components/pickers';
import { FilterBar, RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState, NoResultsState } from '@/components/states';
import { InstallDefaultsDialog, NewTemplateDialog } from '@/components/templates/template-dialogs';
import { TEMPLATE_KIND_LABELS } from '@/lib/document-labels';
import { formatDate } from '@/lib/format';
import { LANGUAGE_LABELS, optionsOf } from '@/lib/labels';
import { pickValidSearch } from '@/lib/search-params';
import { templateListQueryOptions, type TemplateFilters } from '@/lib/templates-api';
import { pageHead } from '@/lib/page-title';

const crumbs = <Crumb current>Templates</Crumb>;

/**
 * Written out, not imported: validateSearch stays in the first download, and
 * importing TEMPLATE_KINDS would bring the whole templates module with it
 * (L-004). The Record type makes the compiler reject a missing or extra kind.
 */
const KINDS: Record<TemplateKind, TemplateKind> = {
  agreement: 'agreement',
  receipt: 'receipt',
  letter: 'letter',
  message: 'message',
};

const TEMPLATE_SEARCH = {
  kind: z.enum(KINDS),
  includeArchived: z.enum(['true', 'false']),
};

/** `/templates`: the organisation's agreement, receipt, letter and message text. */
export const Route = createFileRoute('/_authed/templates/')({
  head: () => pageHead('Templates'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  validateSearch: (raw: Record<string, unknown>): TemplateFilters =>
    pickValidSearch(TEMPLATE_SEARCH, raw),
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    if (!can(context.session.role, 'template.read')) return;
    await context.queryClient.infiniteQuery(templateListQueryOptions(deps));
  },
  pendingComponent: () => (
    <ListPageSkeleton crumbs={crumbs} label="Loading templates" filters={2} />
  ),
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: TemplatesScreen,
});

function TemplatesScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'template.read')) return <PageNoAccess crumbs={crumbs} />;
  return <TemplatesBody role={role} />;
}

function TemplatesBody({ role }: { role: Role }) {
  const filters = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const [dialog, setDialog] = useState<'new' | 'defaults' | null>(null);
  const archivedId = useId();
  const canManage = can(role, 'template.manage');
  const setFilter = (next: Partial<TemplateFilters>) =>
    void navigate({ search: (previous) => ({ ...previous, ...next }), replace: true });
  const clearFilters = () => void navigate({ search: {}, replace: true });
  const hasFilter = Object.keys(filters).length > 0;

  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Templates"
        description="Your agreement, receipt, letter and message text. Each change is saved as a new version; past agreements keep the version they were made from."
        actions={
          canManage ? (
            <>
              <Button variant="secondary" onClick={() => setDialog('defaults')}>
                <PackagePlus aria-hidden="true" />
                Install starting templates
              </Button>
              <Button onClick={() => setDialog('new')}>
                <Plus aria-hidden="true" />
                New template
              </Button>
            </>
          ) : null
        }
      />
      <FilterBar>
        <CodeFilter
          label="Kind"
          allLabel="All kinds"
          value={filters.kind}
          onChange={(kind) => setFilter({ kind })}
          options={optionsOf(Object.values(KINDS), TEMPLATE_KIND_LABELS)}
        />
        <div className="flex h-(--control-h) items-center gap-2">
          <Switch
            id={archivedId}
            checked={filters.includeArchived === 'true'}
            onCheckedChange={(checked) =>
              setFilter({ includeArchived: checked ? 'true' : undefined })
            }
          />
          <label htmlFor={archivedId} className="text-[13px]">
            Show archived
          </label>
        </div>
      </FilterBar>
      <TemplateList
        filters={filters}
        hasFilter={hasFilter}
        onClear={clearFilters}
        onInstall={canManage ? () => setDialog('defaults') : undefined}
      />
      {dialog === 'new' ? <NewTemplateDialog onClose={() => setDialog(null)} /> : null}
      {dialog === 'defaults' ? <InstallDefaultsDialog onClose={() => setDialog(null)} /> : null}
    </Page>
  );
}

function TemplateRow({ template }: { template: TemplateListItem }) {
  return (
    <RecordRow className="flex-wrap sm:flex-nowrap">
      <div className="min-w-0 flex-1">
        <Link
          to="/templates/$templateId"
          params={{ templateId: template.id }}
          className="block truncate text-sm font-medium hover:underline"
        >
          {template.name}
        </Link>
        <p className="text-muted-foreground tabular text-[13px]">
          {`${LANGUAGE_LABELS[template.language]} · Version ${String(template.currentVersion)} · Changed ${formatDate(template.updatedAt)}`}
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {template.isDefault ? <Badge tone="outline">Starting template</Badge> : null}
        {template.archived ? <Badge tone="neutral">Archived</Badge> : null}
        <Badge tone="primary">{TEMPLATE_KIND_LABELS[template.kind]}</Badge>
      </div>
    </RecordRow>
  );
}

function TemplateList({
  filters,
  hasFilter,
  onClear,
  onInstall,
}: {
  filters: TemplateFilters;
  hasFilter: boolean;
  onClear: () => void;
  onInstall: (() => void) | undefined;
}) {
  const templates = useInfiniteQuery(templateListQueryOptions(filters));
  if (templates.isPending) return <ListSkeleton rows={4} label="Loading templates" />;
  if (templates.isError) {
    return <ErrorState error={templates.error} onRetry={() => void templates.refetch()} />;
  }
  const items = templates.data.pages.flatMap((page) => page.items);
  if (items.length === 0 && hasFilter) {
    return (
      <NoResultsState
        title="No templates match"
        description="Try another kind, or clear the filters."
        action={
          <Button variant="secondary" size="sm" onClick={onClear}>
            Clear filters
          </Button>
        }
      />
    );
  }
  if (items.length === 0) {
    return (
      <NoRecordsState
        title="No templates yet"
        description={
          onInstall
            ? 'Start from our templates: a service agreement, a receipt, a letter and a document reminder. Edit them, and have your lawyer approve the agreement before use.'
            : 'The owner of your organisation adds templates.'
        }
        action={
          onInstall ? (
            <Button size="sm" onClick={onInstall}>
              <PackagePlus aria-hidden="true" />
              Install starting templates
            </Button>
          ) : undefined
        }
      />
    );
  }
  return (
    <>
      <RecordList label="Templates">
        {items.map((template) => (
          <TemplateRow key={template.id} template={template} />
        ))}
      </RecordList>
      <ShowMore {...templates} failedText="Could not load more templates. Try again." />
    </>
  );
}
