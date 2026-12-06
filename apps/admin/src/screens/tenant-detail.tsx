import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { PageHeader, Section } from '@/components/page';
import { ErrorState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { ListSkeleton, Skeleton } from '@/components/ui/skeleton';
import { tenantQuery } from '@/lib/admin-api';
import { formatDate, formatDateTime, formatMoney, label } from '@/lib/format';

function Empty({ children }: { children: string }) {
  return <p className="text-muted-foreground text-sm">{children}</p>;
}

/**
 * One tenant's account: profile, owner contact, branches, plan and its
 * history, flags, and every admin action taken on it. IDs and counts only.
 */
export function TenantDetailScreen({
  organisationId,
  canChangePlan,
}: {
  organisationId: string;
  canChangePlan: boolean;
}) {
  const tenant = useQuery(tenantQuery(organisationId));

  if (tenant.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <ListSkeleton rows={4} label="Loading tenant" />
      </div>
    );
  }
  if (tenant.isError) {
    return <ErrorState error={tenant.error} onRetry={() => void tenant.refetch()} />;
  }

  const { organisation, owner, branches, subscription, planChanges, flags, adminActions } =
    tenant.data;
  return (
    <>
      <PageHeader
        title={organisation.name}
        description={`${organisation.countryCode} · ${label(organisation.status)} · created ${formatDate(organisation.createdAt)} · ID ${organisation.id}`}
        action={
          canChangePlan && subscription ? (
            <Link
              to="/tenants/$organisationId/plan"
              params={{ organisationId }}
              className={buttonVariants()}
            >
              Change plan or price
            </Link>
          ) : null
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Owner contact">
          {owner ? (
            <p className="text-sm">
              {owner.name} · {owner.email} · <Badge>{label(owner.status)}</Badge>
            </p>
          ) : (
            <Empty>No owner yet.</Empty>
          )}
          <p className="text-muted-foreground text-sm">
            {tenant.data.activeMemberCount} active members in total. Other members are not shown
            here.
          </p>
        </Section>

        <Section title="Plan">
          {subscription ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Plan</dt>
              <dd>
                {subscription.planCode}
                {subscription.pendingPlanCode
                  ? ` (moves to ${subscription.pendingPlanCode} on ${formatDate(subscription.nextBillingDate)})`
                  : ''}
              </dd>
              <dt className="text-muted-foreground">Status</dt>
              <dd>{label(subscription.status)}</dd>
              <dt className="text-muted-foreground">Billing</dt>
              <dd>{label(subscription.billingRail)}</dd>
              <dt className="text-muted-foreground">Next billing date</dt>
              <dd>{formatDate(subscription.nextBillingDate)}</dd>
              {subscription.pilotEndsAt ? (
                <>
                  <dt className="text-muted-foreground">Pilot ends</dt>
                  <dd>{formatDate(subscription.pilotEndsAt)}</dd>
                </>
              ) : null}
              {subscription.trialEndsAt ? (
                <>
                  <dt className="text-muted-foreground">Trial ends</dt>
                  <dd>{formatDate(subscription.trialEndsAt)}</dd>
                </>
              ) : null}
              {subscription.customPriceMinorUnits !== null && subscription.customPriceEndsAt ? (
                <>
                  <dt className="text-muted-foreground">Custom price</dt>
                  <dd>
                    {formatMoney(subscription.customPriceMinorUnits, subscription.currency)} until{' '}
                    {formatDate(subscription.customPriceEndsAt)}
                  </dd>
                </>
              ) : null}
            </dl>
          ) : (
            <Empty>No subscription.</Empty>
          )}
        </Section>

        <Section title={`Branches (${String(branches.length)})`}>
          {branches.length ? (
            <ul className="text-sm">
              {branches.map((branch) => (
                <li key={branch.id}>{branch.name}</li>
              ))}
            </ul>
          ) : (
            <Empty>No branches yet.</Empty>
          )}
        </Section>

        <Section title="Feature flags for this tenant">
          {flags.length ? (
            <ul className="space-y-1 text-sm">
              {flags.map((flag) => (
                <li key={flag.id} className="flex flex-wrap items-center gap-2">
                  <code>{flag.key}</code>
                  <Badge tone={flag.enabled ? 'strong' : 'warning'}>
                    {flag.enabled ? 'On' : 'Off'}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No tenant flags. Global flags apply.</Empty>
          )}
          <Link
            to="/flags"
            search={{ organisationId }}
            className="text-primary text-sm underline underline-offset-4"
          >
            Manage flags for this tenant
          </Link>
        </Section>
      </div>

      <div className="mt-4 grid gap-4">
        <Section title="Plan history">
          {planChanges.length ? (
            <ul className="divide-y text-sm">
              {planChanges.map((change) => (
                <li key={change.id} className="py-2">
                  <p>
                    <span className="font-medium">{label(change.kind)}</span>:{' '}
                    {change.fromPlanCode ? `${change.fromPlanCode} to ` : ''}
                    {change.toPlanCode}, effective {formatDate(change.effectiveFrom)}
                  </p>
                  <p className="text-muted-foreground">
                    {formatDateTime(change.at)} UTC · staff {change.changedByStaffId} ·{' '}
                    {change.reason}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No plan changes.</Empty>
          )}
        </Section>
        <Section title="Admin actions on this tenant">
          {adminActions.length ? (
            <ul className="divide-y text-sm">
              {adminActions.map((event) => (
                <li key={event.id} className="py-2">
                  <p className="font-medium">{event.action}</p>
                  <p className="text-muted-foreground">
                    {formatDateTime(event.occurredAt)} UTC · staff {event.staffId}
                    {event.reason ? ` · ${event.reason}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No admin actions.</Empty>
          )}
        </Section>
      </div>
    </>
  );
}
