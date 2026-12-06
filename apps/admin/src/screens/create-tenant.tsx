import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { CopyOnce } from '@/components/copy-once';
import { Field } from '@/components/field';
import { FormError, issueFor } from '@/components/form-error';
import { PageHeader, Section } from '@/components/page';
import { ReasonField, reasonError } from '@/components/reason-field';
import { ErrorState, NoRecordsState } from '@/components/states';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { ListSkeleton } from '@/components/ui/skeleton';
import { adminChanges, adminKeys, plansQuery } from '@/lib/admin-api';
import { formatMoney, label } from '@/lib/format';

type Rail = 'npr' | 'dodo';
type Status = 'trial' | 'pilot' | 'active';

const RAIL_CURRENCY: Record<Rail, string> = { npr: 'NPR', dodo: 'USD' };

interface Draft {
  organisationName: string;
  countryCode: string;
  branchName: string;
  billingRail: Rail;
  planCode: string;
  status: Status;
  endsOn: string;
  ownerName: string;
  ownerEmail: string;
  reason: string;
}

const EMPTY: Draft = {
  organisationName: '',
  countryCode: 'NP',
  branchName: 'Main branch',
  billingRail: 'npr',
  planCode: '',
  status: 'pilot',
  endsOn: '',
  ownerName: '',
  ownerEmail: '',
  reason: '',
};

function localErrors(draft: Draft): Partial<Record<keyof Draft, string>> {
  return {
    ...(draft.organisationName.trim() ? {} : { organisationName: 'Enter the consultancy name' }),
    ...(/^[A-Z]{2}$/.test(draft.countryCode)
      ? {}
      : { countryCode: 'Two capital letters, such as NP' }),
    ...(draft.branchName.trim() ? {} : { branchName: 'Enter the first branch name' }),
    ...(draft.planCode ? {} : { planCode: 'Choose a plan' }),
    ...(draft.status !== 'active' && !draft.endsOn
      ? { endsOn: `Choose when the ${draft.status} ends` }
      : {}),
    ...(draft.ownerName.trim() ? {} : { ownerName: "Enter the owner's name" }),
    ...(draft.ownerEmail.includes('@') ? {} : { ownerEmail: "Enter the owner's email" }),
    ...(reasonError(draft.reason) ? { reason: reasonError(draft.reason) } : {}),
  };
}

/**
 * Creates a consultancy: organisation, first branch, plan and the owner's
 * invite. The invite link is shown once, for the admin to send.
 */
export function CreateTenantScreen() {
  const queryClient = useQueryClient();
  const plans = useQuery(plansQuery);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [checked, setChecked] = useState(false);
  const create = useMutation({
    mutationFn: adminChanges.createTenant,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: adminKeys.tenantLists }),
  });

  const set = (field: keyof Draft) => (value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
  };
  const errors = checked ? localErrors(draft) : {};
  const error = (field: keyof Draft, path = `body.${field}`) =>
    errors[field] ?? issueFor(create.error, path);

  if (plans.isPending) return <ListSkeleton rows={6} label="Loading plans" />;
  if (plans.isError) return <ErrorState error={plans.error} onRetry={() => void plans.refetch()} />;

  const railPlans = plans.data.items.filter(
    (plan) => plan.active && plan.currency === RAIL_CURRENCY[draft.billingRail],
  );
  if (plans.data.items.length === 0) {
    return (
      <NoRecordsState
        title="No plans yet"
        description="A tenant needs a plan. Run the development seed, or add plans first."
      />
    );
  }

  if (create.isSuccess) {
    return (
      <>
        <PageHeader title="Tenant created" description={`${draft.organisationName} is set up.`} />
        <div className="max-w-xl space-y-4">
          <CopyOnce label={`Owner invite for ${draft.ownerEmail}`} value={create.data.inviteUrl} />
          <Link
            to="/tenants/$organisationId"
            params={{ organisationId: create.data.organisationId }}
            className={buttonVariants({ variant: 'outline' })}
          >
            Open the tenant
          </Link>
        </div>
      </>
    );
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (Object.keys(localErrors(draft)).length > 0) return;
    const { endsOn, ...rest } = draft;
    create.mutate({
      ...rest,
      ...(draft.status === 'trial' ? { trialEndsOn: endsOn } : {}),
      ...(draft.status === 'pilot' ? { pilotEndsOn: endsOn } : {}),
    });
  }

  return (
    <>
      <PageHeader
        title="Create tenant"
        description="A new consultancy and an invite for its owner."
      />
      <form noValidate onSubmit={submit} className="max-w-xl space-y-4">
        <Section title="Consultancy">
          <Field label="Name" error={error('organisationName')}>
            <Input
              value={draft.organisationName}
              onChange={(event) => {
                set('organisationName')(event.target.value);
              }}
            />
          </Field>
          <Field
            label="Country code"
            hint="Two letters, for example NP."
            error={error('countryCode')}
          >
            <Input
              maxLength={2}
              value={draft.countryCode}
              onChange={(event) => {
                set('countryCode')(event.target.value.toUpperCase());
              }}
            />
          </Field>
          <Field label="First branch" error={error('branchName')}>
            <Input
              value={draft.branchName}
              onChange={(event) => {
                set('branchName')(event.target.value);
              }}
            />
          </Field>
        </Section>
        <Section title="Plan">
          <Field label="Billing rail" error={error('billingRail')}>
            <Select
              value={draft.billingRail}
              onChange={(event) => {
                setDraft((current) => ({
                  ...current,
                  billingRail: event.target.value as Rail,
                  planCode: '',
                }));
              }}
            >
              <option value="npr">{label('npr')}</option>
              <option value="dodo">{label('dodo')}</option>
            </Select>
          </Field>
          <Field label="Plan" error={error('planCode')}>
            <Select
              value={draft.planCode}
              onChange={(event) => {
                set('planCode')(event.target.value);
              }}
            >
              <option value="">Choose a plan</option>
              {railPlans.map((plan) => (
                <option key={plan.code} value={plan.code}>
                  {plan.name}, {formatMoney(plan.priceMinorUnits, plan.currency)} per{' '}
                  {plan.interval}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Start as" error={error('status')}>
            <Select
              value={draft.status}
              onChange={(event) => {
                set('status')(event.target.value);
              }}
            >
              <option value="pilot">{label('pilot')}</option>
              <option value="trial">{label('trial')}</option>
              <option value="active">{label('active')}</option>
            </Select>
          </Field>
          {draft.status !== 'active' ? (
            <Field
              label={`${label(draft.status)} ends on`}
              error={error(
                'endsOn',
                draft.status === 'trial' ? 'body.trialEndsOn' : 'body.pilotEndsOn',
              )}
            >
              <Input
                type="date"
                value={draft.endsOn}
                onChange={(event) => {
                  set('endsOn')(event.target.value);
                }}
              />
            </Field>
          ) : null}
        </Section>
        <Section title="Owner">
          <Field label="Owner's name" error={error('ownerName')}>
            <Input
              value={draft.ownerName}
              onChange={(event) => {
                set('ownerName')(event.target.value);
              }}
            />
          </Field>
          <Field label="Owner's email" error={error('ownerEmail')}>
            <Input
              type="email"
              value={draft.ownerEmail}
              onChange={(event) => {
                set('ownerEmail')(event.target.value);
              }}
            />
          </Field>
        </Section>
        <ReasonField value={draft.reason} onChange={set('reason')} error={error('reason')} />
        <FormError error={create.error} />
        <Button type="submit" disabled={create.isPending}>
          {create.isPending ? 'Creating' : 'Create tenant'}
        </Button>
      </form>
    </>
  );
}
