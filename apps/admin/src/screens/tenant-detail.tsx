import {
  Avatar,
  Badge,
  Button,
  Crumb,
  DescriptionList,
  ListSkeleton,
  Page,
  PageHeader,
  Section,
  Skeleton,
} from '@aos/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { CreditCard, Flag } from 'lucide-react';
import type { ReactNode } from 'react';
import { ErrorState } from '@/components/states';
import { tenantQuery } from '@/lib/admin-api';
import { auditActionLabel } from '@/lib/audit-actions';
import { formatDate, formatDateTime, formatMoney, label } from '@/lib/format';
import { useStaffNames } from '@/lib/staff-names';

function Quiet({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground px-4 py-6 text-center text-[13px]">{children}</p>;
}

function CopyableId({ id }: { id: string }) {
  return (
    <span className="text-faint-foreground inline-flex items-center gap-1 font-mono text-xs">
      ID {id}
    </span>
  );
}

const crumbsFor = (name: ReactNode) => (
  <>
    <Crumb>
      <Link to="/tenants">Tenants</Link>
    </Crumb>
    <Crumb current>{name}</Crumb>
  </>
);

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
  const staff = useStaffNames();

  if (tenant.isPending) {
    return (
      <Page crumbs={crumbsFor(<Skeleton className="h-3.5 w-28" />)}>
        <div className="mb-8 grid gap-2">
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-4 w-80" />
        </div>
        <ListSkeleton rows={4} label="Loading tenant" />
      </Page>
    );
  }
  if (tenant.isError) {
    return (
      <Page crumbs={crumbsFor('Tenant')}>
        <ErrorState error={tenant.error} onRetry={() => void tenant.refetch()} />
      </Page>
    );
  }

  const { organisation, owner, branches, subscription, planChanges, flags, adminActions } =
    tenant.data;
  const planItems = subscription
    ? [
        {
          label: 'Plan',
          value: (
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs">{subscription.planCode}</span>
              {subscription.pendingPlanCode ? (
                <span className="text-muted-foreground font-normal">
                  moves to <span className="font-mono text-xs">{subscription.pendingPlanCode}</span>{' '}
                  on {formatDate(subscription.nextBillingDate)}
                </span>
              ) : null}
            </span>
          ),
        },
        { label: 'Status', value: label(subscription.status) },
        { label: 'Billing', value: label(subscription.billingRail) },
        { label: 'Next billing date', value: formatDate(subscription.nextBillingDate) },
        ...(subscription.pilotEndsAt
          ? [{ label: 'Pilot ends', value: formatDate(subscription.pilotEndsAt) }]
          : []),
        ...(subscription.trialEndsAt
          ? [{ label: 'Trial ends', value: formatDate(subscription.trialEndsAt) }]
          : []),
        ...(subscription.customPriceMinorUnits !== null && subscription.customPriceEndsAt
          ? [
              {
                label: 'Custom price',
                value: `${formatMoney(subscription.customPriceMinorUnits, subscription.currency)} until ${formatDate(subscription.customPriceEndsAt)}`,
              },
            ]
          : []),
      ]
    : [];

  return (
    <Page crumbs={crumbsFor(organisation.name)}>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <Avatar name={organisation.name} size="lg" shape="square" />
            {organisation.name}
          </span>
        }
        meta={
          <>
            <Badge tone={organisation.status === 'active' ? 'success' : 'danger'} dot>
              {label(organisation.status)}
            </Badge>
            <span>{organisation.countryCode}</span>
            <span>Created {formatDate(organisation.createdAt)}</span>
            <CopyableId id={organisation.id} />
          </>
        }
        actions={
          <>
            <Button variant="secondary" asChild>
              <Link to="/flags" search={{ organisationId }}>
                <Flag aria-hidden="true" />
                Flags
              </Link>
            </Button>
            {canChangePlan && subscription ? (
              <Button asChild>
                <Link to="/tenants/$organisationId/plan" params={{ organisationId }}>
                  <CreditCard aria-hidden="true" />
                  Plan and price
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <div className="grid gap-8 lg:grid-cols-2">
        <Section title="Plan">
          {subscription ? <DescriptionList items={planItems} /> : <Quiet>No subscription.</Quiet>}
        </Section>

        <div className="grid content-start gap-8">
          <Section
            title="Owner contact"
            description={`${String(tenant.data.activeMemberCount)} active members in total. Other members are not shown here.`}
          >
            {owner ? (
              <div className="flex items-center gap-3 px-4 py-3">
                <Avatar name={owner.name} size="lg" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">{owner.name}</p>
                  <p className="text-muted-foreground truncate text-[13px]">{owner.email}</p>
                </div>
                <Badge tone={owner.status === 'active' ? 'success' : 'neutral'} dot>
                  {label(owner.status)}
                </Badge>
              </div>
            ) : (
              <Quiet>No owner yet.</Quiet>
            )}
          </Section>

          <Section
            title="Branches"
            actions={
              <span className="text-faint-foreground tabular text-xs">{branches.length}</span>
            }
          >
            {branches.length ? (
              <ul className="divide-y">
                {branches.map((branch) => (
                  <li key={branch.id} className="px-4 py-2.5 text-[13px]">
                    {branch.name}
                  </li>
                ))}
              </ul>
            ) : (
              <Quiet>No branches yet.</Quiet>
            )}
          </Section>
        </div>

        <Section
          title="Feature flags for this tenant"
          description="Global flags apply as well. Off always wins."
          actions={
            <Button variant="link" size="sm" asChild>
              <Link to="/flags" search={{ organisationId }}>
                Manage
              </Link>
            </Button>
          }
        >
          {flags.length ? (
            <ul className="divide-y">
              {flags.map((flag) => (
                <li key={flag.id} className="flex items-center justify-between gap-2 px-4 py-2.5">
                  <code className="truncate font-mono text-xs">{flag.key}</code>
                  <Badge tone={flag.enabled ? 'success' : 'neutral'} dot>
                    {flag.enabled ? 'On' : 'Off'}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <Quiet>No tenant flags. Global flags apply.</Quiet>
          )}
        </Section>

        <Section title="Plan history">
          {planChanges.length ? (
            <ol className="divide-y">
              {planChanges.map((change) => (
                <li key={change.id} className="grid gap-1 px-4 py-3 text-[13px]">
                  <p>
                    <span className="font-medium">{label(change.kind)}</span>
                    <span className="text-muted-foreground">
                      {' '}
                      {change.fromPlanCode ? `${change.fromPlanCode} to ` : ''}
                      {change.toPlanCode}, from {formatDate(change.effectiveFrom)}
                    </span>
                  </p>
                  <p className="text-foreground/90">“{change.reason}”</p>
                  <p className="text-faint-foreground text-xs">
                    {staff.nameOf(change.changedByStaffId)} · {formatDateTime(change.at)} UTC
                  </p>
                </li>
              ))}
            </ol>
          ) : (
            <Quiet>No plan changes.</Quiet>
          )}
        </Section>

        <Section title="Admin actions on this tenant" className="lg:col-span-2">
          {adminActions.length ? (
            <ol className="divide-y">
              {adminActions.map((event) => {
                const who = staff.nameOf(event.staffId);
                return (
                  <li key={event.id} className="flex items-start gap-3 px-4 py-3 text-[13px]">
                    <Avatar name={who} size="sm" className="mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p>
                        <span className="font-medium">{who}</span>{' '}
                        <span className="text-muted-foreground">
                          {auditActionLabel(event.action).toLowerCase()}
                        </span>
                      </p>
                      {event.reason ? <p className="mt-0.5">“{event.reason}”</p> : null}
                    </div>
                    <time
                      dateTime={event.occurredAt}
                      className="text-faint-foreground tabular shrink-0 text-xs"
                    >
                      {formatDateTime(event.occurredAt)} UTC
                    </time>
                  </li>
                );
              })}
            </ol>
          ) : (
            <Quiet>No admin actions.</Quiet>
          )}
        </Section>
      </div>
    </Page>
  );
}
