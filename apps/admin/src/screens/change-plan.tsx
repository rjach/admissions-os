import type { Plan, TenantDetail } from '@aos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState, type SubmitEvent, type ReactNode } from 'react';
import { Field } from '@/components/field';
import { FormError, issueFor } from '@/components/form-error';
import { PageHeader, Section } from '@/components/page';
import { ReasonField, reasonError } from '@/components/reason-field';
import { ErrorState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { ListSkeleton } from '@/components/ui/skeleton';
import { adminChanges, adminKeys, plansQuery, tenantQuery } from '@/lib/admin-api';
import { formatDate, formatMoney, label } from '@/lib/format';

const MINOR_UNITS_PER_MAJOR = 100;

type Submit = (body: Record<string, unknown>) => Promise<unknown>;

/** A problem found before sending: which field, and what to say. */
interface LocalProblem {
  path: string;
  message: string;
}

/** One change form: its fields, the reason, the error and the success line. */
function ChangeForm({
  title,
  submitLabel,
  validate,
  body,
  send,
  children,
}: {
  title: string;
  submitLabel: string;
  validate: () => LocalProblem | undefined;
  body: () => Record<string, unknown>;
  send: Submit;
  children: (error: unknown) => ReactNode;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const change = useMutation({
    mutationFn: send,
    onSuccess: async () => {
      setReason('');
      setChecked(false);
      await queryClient.invalidateQueries({ queryKey: adminKeys.allTenants });
    },
  });
  const fieldError = checked ? validate() : undefined;
  const reasonProblem = checked ? reasonError(reason) : undefined;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (validate() || reasonError(reason)) return;
    change.mutate({ ...body(), reason });
  }

  return (
    <Section title={title}>
      <form noValidate onSubmit={submit} className="space-y-3">
        {children(fieldError ?? change.error)}
        <ReasonField
          value={reason}
          onChange={setReason}
          error={reasonProblem ?? issueFor(change.error, 'body.reason')}
        />
        <FormError error={change.error} />
        {change.isSuccess ? (
          <p role="status" className="text-sm font-medium">
            Saved. The tenant sees this change in its audit log as Admissions OS support.
          </p>
        ) : null}
        <Button type="submit" disabled={change.isPending}>
          {change.isPending ? 'Saving' : submitLabel}
        </Button>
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
      submitLabel="Change plan"
      validate={() => (planCode ? undefined : { path: 'body.planCode', message: 'Choose a plan' })}
      body={() => ({ planCode, effect })}
      send={(body) => adminChanges.changePlan(tenant.organisation.id, body)}
    >
      {(problem) => (
        <>
          <Field label="New plan" error={fieldMessage(problem, 'body.planCode')}>
            <Select
              value={planCode}
              onChange={(event) => {
                setPlanCode(event.target.value);
              }}
            >
              <option value="">Choose a plan</option>
              {choices.map((plan) => (
                <option key={plan.code} value={plan.code}>
                  {plan.name}, {formatMoney(plan.priceMinorUnits, plan.currency)} per{' '}
                  {plan.interval}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Takes effect"
            hint={`Upgrades now are charged pro rata on the next invoice. The next billing date is ${formatDate(subscription.nextBillingDate)}.`}
          >
            <Select
              value={effect}
              onChange={(event) => {
                setEffect(event.target.value as 'now' | 'next_billing_date');
              }}
            >
              <option value="next_billing_date">{label('next_billing_date')}</option>
              <option value="now">{label('now')}</option>
            </Select>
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
      submitLabel="Set custom price"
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
        <>
          <Field
            label={`Price per branch per month, ${currency}`}
            hint="Overrides the plan price until the end date."
            error={fieldMessage(problem, 'body.priceMinorUnits')}
          >
            <Input
              inputMode="decimal"
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
              }}
            />
          </Field>
          <Field
            label="Ends on"
            hint="Required. A custom price always ends."
            error={fieldMessage(problem, 'body.endsOn')}
          >
            <Input
              type="date"
              value={endsOn}
              onChange={(event) => {
                setEndsOn(event.target.value);
              }}
            />
          </Field>
        </>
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
      submitLabel="Extend pilot"
      validate={() =>
        pilotEndsOn ? undefined : { path: 'body.pilotEndsOn', message: 'Choose the new end date' }
      }
      body={() => ({ pilotEndsOn })}
      send={(body) => adminChanges.extendPilot(tenant.organisation.id, body)}
    >
      {(problem) => (
        <Field
          label="Pilot now ends on"
          hint={
            current
              ? `Currently ends ${formatDate(current)}. The first invoice moves with it.`
              : undefined
          }
          error={fieldMessage(problem, 'body.pilotEndsOn')}
        >
          <Input
            type="date"
            value={pilotEndsOn}
            onChange={(event) => {
              setPilotEndsOn(event.target.value);
            }}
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
  if (tenant.isPending || plans.isPending) return <ListSkeleton rows={6} label="Loading plan" />;
  if (tenant.isError)
    return <ErrorState error={tenant.error} onRetry={() => void tenant.refetch()} />;
  if (plans.isError) return <ErrorState error={plans.error} onRetry={() => void plans.refetch()} />;

  const subscription = tenant.data.subscription;
  return (
    <>
      <PageHeader
        title={`Plan and price: ${tenant.data.organisation.name}`}
        description={
          subscription
            ? `On ${subscription.planCode}, ${label(subscription.status)}, billed by ${label(subscription.billingRail)}.`
            : 'This tenant has no subscription.'
        }
        action={
          <Link
            to="/tenants/$organisationId"
            params={{ organisationId }}
            className="text-primary text-sm underline underline-offset-4"
          >
            Back to the tenant
          </Link>
        }
      />
      <div className="grid max-w-2xl gap-4">
        <PlanForm tenant={tenant.data} plans={plans.data.items} />
        {canSetCustomPrice ? <CustomPriceForm tenant={tenant.data} /> : null}
        {subscription?.status === 'pilot' ? <ExtendPilotForm tenant={tenant.data} /> : null}
      </div>
    </>
  );
}
