import {
  Button,
  Crumb,
  DatePicker,
  Field,
  Input,
  ListSkeleton,
  Page,
  PageHeader,
  SegmentedControl,
  Section,
  Select,
  toast,
  todayIso,
  addDays,
  type DatePreset,
} from '@aos/ui';
import type { Plan, TenantDetail } from '@aos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState, type ReactNode, type SubmitEvent } from 'react';
import { FormError, issueFor } from '@/components/form-error';
import { ReasonField, reasonError } from '@/components/reason-field';
import { ErrorState } from '@/components/states';
import { adminChanges, adminKeys, plansQuery, tenantQuery } from '@/lib/admin-api';
import { formatDate, formatMoney, label } from '@/lib/format';

const MINOR_UNITS_PER_MAJOR = 100;

const END_PRESETS: DatePreset[] = [
  { label: 'In 30 days', days: 30 },
  { label: 'In 60 days', days: 60 },
  { label: 'In 3 months', months: 3 },
  { label: 'In 6 months', months: 6 },
];

type Submit = (body: Record<string, unknown>) => Promise<unknown>;

/** A problem found before sending: which field, and what to say. */
interface LocalProblem {
  path: string;
  message: string;
}

/** One change form: its fields, the reason, the error, and a toast on success. */
function ChangeForm({
  title,
  description,
  submitLabel,
  pendingLabel,
  successMessage,
  validate,
  body,
  send,
  children,
}: {
  title: string;
  description: string;
  submitLabel: string;
  pendingLabel: string;
  successMessage: string;
  validate: () => LocalProblem | undefined;
  body: () => Record<string, unknown>;
  send: Submit;
  children: (problem: unknown) => ReactNode;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const change = useMutation({
    mutationFn: send,
    onSuccess: async () => {
      setReason('');
      setChecked(false);
      toast.success(successMessage, {
        description: 'The tenant sees this in its audit log as Admissions OS support.',
      });
      await queryClient.invalidateQueries({ queryKey: adminKeys.allTenants });
    },
  });
  const fieldError = checked ? validate() : undefined;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (validate() || reasonError(reason)) return;
    change.mutate({ ...body(), reason });
  }

  return (
    <Section title={title} description={description}>
      <form noValidate onSubmit={submit} className="grid gap-4 p-4 sm:p-5">
        {children(fieldError ?? change.error)}
        <ReasonField
          value={reason}
          onChange={setReason}
          error={
            (checked ? reasonError(reason) : undefined) ?? issueFor(change.error, 'body.reason')
          }
        />
        <FormError error={change.error} />
        <div className="flex justify-end border-t pt-4">
          <Button type="submit" pending={change.isPending}>
            {change.isPending ? pendingLabel : submitLabel}
          </Button>
        </div>
      </form>
    </Section>
  );
}

function isLocalProblem(problem: unknown): problem is LocalProblem {
  return (
    typeof problem === 'object' && problem !== null && 'path' in problem && 'message' in problem
  );
}

/** The message for one field: from the check before sending, or from the API's issue list. */
function fieldMessage(problem: unknown, path: string): string | undefined {
  if (isLocalProblem(problem)) return problem.path === path ? problem.message : undefined;
  return issueFor(problem, path);
}

function planPrice(plan: Plan): string {
  return `${formatMoney(plan.priceMinorUnits, plan.currency)} per branch per ${plan.interval}`;
}

function PlanForm({ tenant, plans }: { tenant: TenantDetail; plans: Plan[] }) {
  const subscription = tenant.subscription;
  const [planCode, setPlanCode] = useState('');
  const [effect, setEffect] = useState<'now' | 'next_billing_date'>('next_billing_date');
  if (!subscription) return null;
  const choices = plans.filter(
    (plan) =>
      plan.active && plan.currency === subscription.currency && plan.code !== subscription.planCode,
  );
  return (
    <ChangeForm
      title="Change plan"
      description={`Currently on ${subscription.planName ?? subscription.planCode}. Only plans billed in ${subscription.currency} are offered.`}
      submitLabel="Change plan"
      pendingLabel="Changing plan"
      successMessage="Plan changed"
      validate={() => (planCode ? undefined : { path: 'body.planCode', message: 'Choose a plan' })}
      body={() => ({ planCode, effect })}
      send={(body) => adminChanges.changePlan(tenant.organisation.id, body)}
    >
      {(problem) => (
        <>
          <Field label="New plan" error={fieldMessage(problem, 'body.planCode')}>
            <Select
              value={planCode}
              onChange={setPlanCode}
              placeholder={choices.length ? 'Choose a plan' : 'No other plan in this currency'}
              disabled={choices.length === 0}
              options={choices.map((plan) => ({
                value: plan.code,
                label: plan.name,
                description: planPrice(plan),
              }))}
            />
          </Field>
          <Field
            label="Takes effect"
            hint={`Upgrades that take effect now are charged pro rata on the next invoice, ${formatDate(subscription.nextBillingDate)}.`}
          >
            <SegmentedControl
              value={effect}
              onChange={setEffect}
              options={[
                { value: 'next_billing_date', label: label('next_billing_date') },
                { value: 'now', label: label('now') },
              ]}
            />
          </Field>
        </>
      )}
    </ChangeForm>
  );
}

function CustomPriceForm({ tenant }: { tenant: TenantDetail }) {
  const [amount, setAmount] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const currency = tenant.subscription?.currency ?? '';
  const minorUnits = Math.round(Number(amount) * MINOR_UNITS_PER_MAJOR);
  return (
    <ChangeForm
      title="Custom price"
      description="Overrides the plan price until the end date. A custom price always ends."
      submitLabel="Set custom price"
      pendingLabel="Saving price"
      successMessage="Custom price set"
      validate={() => {
        if (amount === '' || !Number.isFinite(minorUnits) || minorUnits < 0) {
          return { path: 'body.priceMinorUnits', message: 'Enter a price' };
        }
        return endsOn ? undefined : { path: 'body.endsOn', message: 'Choose an end date' };
      }}
      body={() => ({ priceMinorUnits: minorUnits, endsOn })}
      send={(body) => adminChanges.setCustomPrice(tenant.organisation.id, body)}
    >
      {(problem) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Price per branch per month"
            error={fieldMessage(problem, 'body.priceMinorUnits')}
          >
            <Input
              inputMode="decimal"
              placeholder="0.00"
              className="tabular pl-14"
              value={amount}
              leading={<span className="text-xs font-medium">{currency}</span>}
              onChange={(event) => {
                setAmount(event.target.value.replace(/[^\d.]/g, ''));
              }}
            />
          </Field>
          <Field label="Ends on" error={fieldMessage(problem, 'body.endsOn')}>
            <DatePicker
              value={endsOn}
              onChange={setEndsOn}
              min={addDays(todayIso(), 1)}
              presets={END_PRESETS}
            />
          </Field>
        </div>
      )}
    </ChangeForm>
  );
}

function ExtendPilotForm({ tenant }: { tenant: TenantDetail }) {
  const [pilotEndsOn, setPilotEndsOn] = useState('');
  const current = tenant.subscription?.pilotEndsAt;
  return (
    <ChangeForm
      title="Extend pilot"
      description={
        current
          ? `The pilot ends ${formatDate(current)}. The first invoice moves with it.`
          : 'The first invoice moves with the pilot end date.'
      }
      submitLabel="Extend pilot"
      pendingLabel="Extending pilot"
      successMessage="Pilot extended"
      validate={() =>
        pilotEndsOn ? undefined : { path: 'body.pilotEndsOn', message: 'Choose the new end date' }
      }
      body={() => ({ pilotEndsOn })}
      send={(body) => adminChanges.extendPilot(tenant.organisation.id, body)}
    >
      {(problem) => (
        <Field label="Pilot now ends on" error={fieldMessage(problem, 'body.pilotEndsOn')}>
          <DatePicker
            value={pilotEndsOn}
            onChange={setPilotEndsOn}
            min={current ? addDays(current.slice(0, 10), 1) : addDays(todayIso(), 1)}
            presets={END_PRESETS}
          />
        </Field>
      )}
    </ChangeForm>
  );
}

/** Plan and price for one tenant. Each change needs a reason and is shown to the tenant. */
export function ChangePlanScreen({
  organisationId,
  canSetCustomPrice,
}: {
  organisationId: string;
  canSetCustomPrice: boolean;
}) {
  const tenant = useQuery(tenantQuery(organisationId));
  const plans = useQuery(plansQuery);
  const name = tenant.data?.organisation.name ?? 'Tenant';
  const crumbs = (
    <>
      <Crumb>
        <Link to="/tenants">Tenants</Link>
      </Crumb>
      <Crumb>
        <Link to="/tenants/$organisationId" params={{ organisationId }}>
          {name}
        </Link>
      </Crumb>
      <Crumb current>Plan and price</Crumb>
    </>
  );

  if (tenant.isPending || plans.isPending) {
    return (
      <Page crumbs={crumbs} width="narrow">
        <ListSkeleton rows={6} label="Loading plan" />
      </Page>
    );
  }
  if (tenant.isError || plans.isError) {
    const failed = tenant.isError ? tenant : plans;
    return (
      <Page crumbs={crumbs} width="narrow">
        <ErrorState error={failed.error} onRetry={() => void failed.refetch()} />
      </Page>
    );
  }

  const subscription = tenant.data.subscription;
  return (
    <Page crumbs={crumbs} width="narrow">
      <PageHeader
        title="Plan and price"
        description={
          subscription
            ? `${name} is on ${subscription.planName ?? subscription.planCode}, ${label(subscription.status).toLowerCase()}, billed by NPR invoice.`
            : `${name} has no subscription.`
        }
      />
      <div className="grid gap-8">
        <PlanForm tenant={tenant.data} plans={plans.data.items} />
        {canSetCustomPrice ? <CustomPriceForm tenant={tenant.data} /> : null}
        {subscription?.status === 'pilot' ? <ExtendPilotForm tenant={tenant.data} /> : null}
      </div>
    </Page>
  );
}
