import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Plus, Search } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { LoadMore } from '@/components/load-more';
import { PageHeader } from '@/components/page';
import { ErrorState, NoRecordsState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ListSkeleton } from '@/components/ui/skeleton';
import { tenantsQuery } from '@/lib/admin-api';
import { formatDate, label } from '@/lib/format';

/** Every consultancy, with plan, billing state and counts. No student data. */
export function TenantsScreen({ canCreate }: { canCreate: boolean }) {
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const tenants = useInfiniteQuery(tenantsQuery(search));
  const items = tenants.data?.pages.flatMap((page) => page.items) ?? [];

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(draft.trim());
  }

  const createLink = canCreate ? (
    <Link to="/tenants/new" className={buttonVariants()}>
      <Plus aria-hidden="true" className="size-4" />
      Create tenant
    </Link>
  ) : null;

  return (
    <>
      <PageHeader
        title="Tenants"
        description="Consultancies on Admissions OS. Counts and account data only."
        action={createLink}
      />
      <form role="search" onSubmit={submit} className="mb-4 flex gap-2">
        <label htmlFor="tenant-search" className="sr-only">
          Search by name
        </label>
        <Input
          id="tenant-search"
          placeholder="Search by name"
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
        />
        <button
          type="submit"
          aria-label="Search"
          className={buttonVariants({ variant: 'outline' })}
        >
          <Search aria-hidden="true" className="size-4" />
        </button>
      </form>
      {tenants.isPending ? (
        <ListSkeleton label="Loading tenants" />
      ) : tenants.isError ? (
        <ErrorState error={tenants.error} onRetry={() => void tenants.refetch()} />
      ) : items.length === 0 ? (
        <NoRecordsState
          title={search ? 'No tenant has that name' : 'No tenants yet'}
          description={
            search
              ? 'Check the spelling, or search for part of the name.'
              : 'Consultancies you create appear here with their plan and counts.'
          }
          action={search ? undefined : createLink}
        />
      ) : (
        <ul className="divide-y rounded-lg border">
          {items.map((tenant) => (
            <li key={tenant.id}>
              <Link
                to="/tenants/$organisationId"
                params={{ organisationId: tenant.id }}
                className="hover:bg-accent grid gap-1 p-4 focus-visible:outline-2 sm:grid-cols-[1fr_auto] sm:items-center"
              >
                <div>
                  <p className="font-medium">{tenant.name}</p>
                  <p className="text-muted-foreground text-sm">
                    {tenant.countryCode} · created {formatDate(tenant.createdAt)} ·{' '}
                    {tenant.branchCount} branches · {tenant.activeMemberCount} active members
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge>{tenant.planCode ?? 'No plan'}</Badge>
                  {tenant.subscriptionStatus ? (
                    <Badge tone={tenant.subscriptionStatus === 'active' ? 'strong' : 'neutral'}>
                      {label(tenant.subscriptionStatus)}
                    </Badge>
                  ) : null}
                </div>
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
    </>
  );
}
