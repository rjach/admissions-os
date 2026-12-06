import {
  Avatar,
  Badge,
  Button,
  Crumb,
  Input,
  ListSkeleton,
  Page,
  PageHeader,
  Spinner,
  useDebouncedValue,
} from '@aos/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChevronRight, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { LoadMore } from '@/components/load-more';
import { ErrorState, NoRecordsState } from '@/components/states';
import { tenantsQuery } from '@/lib/admin-api';
import { formatDate, label } from '@/lib/format';

const STATUS_TONES = { active: 'success', pilot: 'primary', trial: 'warning' } as const;

/** Every consultancy, with plan, billing state and counts. No student data. */
export function TenantsScreen({ canCreate }: { canCreate: boolean }) {
  const [search, setSearch] = useState('');
  const settledSearch = useDebouncedValue(search.trim());
  const tenants = useInfiniteQuery(tenantsQuery(settledSearch));
  const items = tenants.data?.pages.flatMap((page) => page.items) ?? [];
  const searching =
    search.trim() !== settledSearch || (tenants.isFetching && !tenants.isFetchingNextPage);

  const createButton = canCreate ? (
    <Button asChild>
      <Link to="/tenants/new">
        <Plus aria-hidden="true" />
        Create tenant
      </Link>
    </Button>
  ) : null;

  return (
    <Page crumbs={<Crumb current>Tenants</Crumb>}>
      <PageHeader
        title="Tenants"
        description="Consultancies on Admissions OS. Account data and counts only; no student data is shown here."
        actions={createButton}
      />
      <div role="search" className="mb-4 sm:max-w-sm">
        <label htmlFor="tenant-search" className="sr-only">
          Search tenants by name
        </label>
        <Input
          id="tenant-search"
          type="search"
          placeholder="Search by name"
          autoComplete="off"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          leading={<Search />}
          trailing={
            searching && tenants.data ? <Spinner className="text-faint-foreground mr-1.5" /> : null
          }
        />
      </div>
      {tenants.isPending ? (
        <ListSkeleton label="Loading tenants" />
      ) : tenants.isError ? (
        <ErrorState error={tenants.error} onRetry={() => void tenants.refetch()} />
      ) : items.length === 0 ? (
        <NoRecordsState
          title={settledSearch ? 'No tenant has that name' : 'No tenants yet'}
          description={
            settledSearch
              ? 'Check the spelling, or search for part of the name.'
              : 'Consultancies you create appear here with their plan and counts.'
          }
          action={settledSearch ? undefined : createButton}
        />
      ) : (
        <ul className="bg-card shadow-raised divide-y overflow-hidden rounded-lg">
          {items.map((tenant) => (
            <li key={tenant.id}>
              <Link
                to="/tenants/$organisationId"
                params={{ organisationId: tenant.id }}
                className="group hover:bg-accent/60 focus-visible:bg-accent flex items-center gap-3 px-4 py-3 outline-none"
              >
                <Avatar name={tenant.name} size="lg" shape="square" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{tenant.name}</p>
                  <p className="text-muted-foreground tabular mt-0.5 truncate text-[13px]">
                    {tenant.countryCode} · {tenant.branchCount}{' '}
                    {tenant.branchCount === 1 ? 'branch' : 'branches'} · {tenant.activeMemberCount}{' '}
                    active {tenant.activeMemberCount === 1 ? 'member' : 'members'} · since{' '}
                    {formatDate(tenant.createdAt)}
                  </p>
                </div>
                <div className="hidden shrink-0 items-center gap-2 sm:flex">
                  <Badge tone="outline" className="font-mono text-[11px]">
                    {tenant.planCode ?? 'No plan'}
                  </Badge>
                  {tenant.subscriptionStatus ? (
                    <Badge tone={STATUS_TONES[tenant.subscriptionStatus]} dot>
                      {label(tenant.subscriptionStatus)}
                    </Badge>
                  ) : null}
                </div>
                <ChevronRight
                  aria-hidden="true"
                  className="text-faint-foreground size-4 shrink-0 transition-transform group-hover:translate-x-0.5"
                />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <LoadMore
        hasMore={tenants.hasNextPage}
        loading={tenants.isFetchingNextPage}
        onLoad={() => void tenants.fetchNextPage()}
      />
    </Page>
  );
}
