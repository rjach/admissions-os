import { can, type ProviderListItem, type Role } from '@aos/shared';
import { Button, Crumb, ListSkeleton, Page, PageHeader, SegmentedControl } from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import * as z from 'zod/mini';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { ProviderGateBadge } from '@/components/providers/provider-gate-badge';
import { NewProviderDialog } from '@/components/providers/provider-dialogs';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { PROVIDER_CHANNEL_LABELS } from '@/lib/application-labels';
import { providerListQueryOptions, type ProviderFilters } from '@/lib/providers-api';
import { pickValidSearch } from '@/lib/search-params';
import { pageHead } from '@/lib/page-title';

const crumbs = <Crumb current>Providers</Crumb>;

type ListStatus = 'active' | 'archived';

/**
 * Written out, not imported: validateSearch stays in the first download, and
 * importing PROVIDER_LIST_STATUSES would bring the providers module with it.
 */
const STATUSES: Record<ListStatus, ListStatus> = { active: 'active', archived: 'archived' };
const PROVIDER_SEARCH = { status: z.enum(STATUSES) };

const STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'archived', label: 'Archived' },
] as const;

/** `/providers`: the institutions the consultancy applies to, and whether each can take applications. */
export const Route = createFileRoute('/_authed/providers/')({
  head: () => pageHead('Providers'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  validateSearch: (raw: Record<string, unknown>): ProviderFilters =>
    pickValidSearch(PROVIDER_SEARCH, raw),
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    if (!can(context.session.role, 'provider.read')) return;
    await context.queryClient.infiniteQuery(providerListQueryOptions(deps));
  },
  pendingComponent: () => (
    <ListPageSkeleton crumbs={crumbs} label="Loading providers" filters={1} />
  ),
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: ProvidersScreen,
});

function ProvidersScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'provider.read')) return <PageNoAccess crumbs={crumbs} />;
  return <ProvidersBody role={role} />;
}

function ProvidersBody({ role }: { role: Role }) {
  const filters = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const [adding, setAdding] = useState(false);
  const canManage = can(role, 'provider.manage');
  const status = filters.status ?? 'active';

  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Providers"
        description="Institutions you apply to. A provider takes applications once a current registration check and an agreement in force are recorded."
        actions={
          canManage ? (
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" />
              New provider
            </Button>
          ) : null
        }
      />
      <div className="mb-4 sm:w-64">
        <SegmentedControl<ListStatus>
          aria-label="Show"
          value={status}
          onChange={(next) =>
            void navigate({
              search: next === 'active' ? {} : { status: next },
              replace: true,
            })
          }
          options={STATUS_OPTIONS}
        />
      </div>
      <ProviderList filters={filters} onAdd={canManage ? () => setAdding(true) : undefined} />
      {adding ? <NewProviderDialog onClose={() => setAdding(false)} /> : null}
    </Page>
  );
}

function ProviderRow({ provider }: { provider: ProviderListItem }) {
  const code = provider.registration?.registrationCode;
  return (
    <RecordRow className="flex-wrap sm:flex-nowrap">
      <div className="min-w-0 flex-1">
        <Link
          to="/providers/$providerId"
          params={{ providerId: provider.id }}
          className="block truncate text-sm font-medium hover:underline"
        >
          {provider.name}
        </Link>
        <p className="text-muted-foreground truncate text-[13px]">
          {provider.aggregatorName
            ? `${PROVIDER_CHANNEL_LABELS[provider.channel]}: ${provider.aggregatorName}`
            : PROVIDER_CHANNEL_LABELS[provider.channel]}
          {code ? <span className="tabular">{` · Code ${code}`}</span> : null}
        </p>
      </div>
      <ProviderGateBadge gates={provider.gates} archived={provider.archived} />
    </RecordRow>
  );
}

function ProviderList({
  filters,
  onAdd,
}: {
  filters: ProviderFilters;
  onAdd: (() => void) | undefined;
}) {
  const providers = useInfiniteQuery(providerListQueryOptions(filters));
  if (providers.isPending) return <ListSkeleton rows={4} label="Loading providers" />;
  if (providers.isError) {
    return <ErrorState error={providers.error} onRetry={() => void providers.refetch()} />;
  }
  const items = providers.data.pages.flatMap((page) => page.items);
  if (items.length === 0 && filters.status === 'archived') {
    return (
      <NoRecordsState
        title="No archived providers"
        description="Providers you archive appear here. Their past applications are kept."
      />
    );
  }
  if (items.length === 0) {
    return (
      <NoRecordsState
        title="No providers yet"
        description={
          onAdd
            ? 'Add the institutions you apply to, then record a registration check and the agreement dates for each.'
            : 'An owner or branch manager adds the institutions you apply to.'
        }
        action={
          onAdd ? (
            <Button size="sm" onClick={onAdd}>
              <Plus aria-hidden="true" />
              New provider
            </Button>
          ) : undefined
        }
      />
    );
  }
  return (
    <>
      <RecordList label="Providers">
        {items.map((provider) => (
          <ProviderRow key={provider.id} provider={provider} />
        ))}
      </RecordList>
      <ShowMore {...providers} failedText="Could not load more providers. Try again." />
    </>
  );
}
