import {
  Avatar,
  Badge,
  Crumb,
  ListSkeleton,
  Page,
  PageHeader,
  Skeleton,
  TabBar,
  TabBarItem,
} from '@aos/ui';
import type { TenantDetail } from '@aos/shared';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ErrorState } from '@/components/states';
import { tenantQuery } from '@/lib/admin-api';
import { useCanAdmin } from '@/lib/admin-session';
import { formatDate, label } from '@/lib/format';

const TAB_NAMES = { overview: 'Overview', billing: 'Billing', support: 'Support access' } as const;
export type TenantTab = keyof typeof TAB_NAMES;

const crumbsFor = (name: ReactNode, organisationId: string, tab: TenantTab) => (
  <>
    <Crumb>
      <Link to="/tenants">Tenants</Link>
    </Crumb>
    {tab === 'overview' ? (
      <Crumb current>{name}</Crumb>
    ) : (
      <>
        <Crumb>
          <Link to="/tenants/$organisationId" params={{ organisationId }}>
            {name}
          </Link>
        </Crumb>
        <Crumb current>{TAB_NAMES[tab]}</Crumb>
      </>
    )}
  </>
);

/** The status word for an organisation. Suspended is never shown by colour alone. */
export function OrganisationStatusBadge({
  status,
}: {
  status: TenantDetail['organisation']['status'];
}) {
  return (
    <Badge tone={status === 'active' ? 'success' : 'danger'} dot>
      {label(status)}
    </Badge>
  );
}

function TenantTabs({ organisationId }: { organisationId: string }) {
  const canBilling = useCanAdmin('billing.read');
  const canSupport = useCanAdmin('support_access.read');
  if (!canBilling && !canSupport) return null;
  const params = { organisationId };
  const current = { 'aria-current': 'page' } as const;
  return (
    <TabBar label="Tenant views">
      <TabBarItem>
        <Link
          to="/tenants/$organisationId"
          params={params}
          activeOptions={{ exact: true }}
          activeProps={current}
        >
          {TAB_NAMES.overview}
        </Link>
      </TabBarItem>
      {canBilling ? (
        <TabBarItem>
          <Link to="/tenants/$organisationId/billing" params={params} activeProps={current}>
            {TAB_NAMES.billing}
          </Link>
        </TabBarItem>
      ) : null}
      {canSupport ? (
        <TabBarItem>
          <Link to="/tenants/$organisationId/support" params={params} activeProps={current}>
            {TAB_NAMES.support}
          </Link>
        </TabBarItem>
      ) : null}
    </TabBar>
  );
}

/**
 * The frame of every view of one tenant: where you are, the name and status,
 * the view's actions, and the tabs. Each tab renders its own body and its own
 * states once the tenant has loaded.
 */
export function TenantPage({
  organisationId,
  tab,
  actions,
  loadingLabel,
  children,
}: {
  organisationId: string;
  tab: TenantTab;
  actions?: (tenant: TenantDetail) => ReactNode;
  /** Read by screen readers while the tenant loads. */
  loadingLabel: string;
  children: (tenant: TenantDetail) => ReactNode;
}) {
  const tenant = useQuery(tenantQuery(organisationId));

  if (tenant.isPending) {
    return (
      <Page crumbs={crumbsFor(<Skeleton className="h-3.5 w-28" />, organisationId, tab)}>
        <div className="mb-8 grid gap-2">
          <Skeleton className="h-7 w-64 max-w-full" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <ListSkeleton rows={4} label={loadingLabel} />
      </Page>
    );
  }
  if (tenant.isError) {
    return (
      <Page crumbs={crumbsFor('Tenant', organisationId, tab)}>
        <ErrorState error={tenant.error} onRetry={() => void tenant.refetch()} />
      </Page>
    );
  }

  const { organisation } = tenant.data;
  return (
    <Page crumbs={crumbsFor(organisation.name, organisationId, tab)}>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <Avatar name={organisation.name} size="lg" shape="square" />
            {organisation.name}
          </span>
        }
        meta={
          <>
            <OrganisationStatusBadge status={organisation.status} />
            <span>{organisation.countryCode}</span>
            <span>Created {formatDate(organisation.createdAt)}</span>
            <span className="text-faint-foreground font-mono text-xs">ID {organisation.id}</span>
          </>
        }
        actions={actions?.(tenant.data)}
      />
      <TenantTabs organisationId={organisationId} />
      {children(tenant.data)}
    </Page>
  );
}
