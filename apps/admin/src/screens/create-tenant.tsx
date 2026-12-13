import {
  FIELD_EXAMPLES,
  addDays,
  Button,
  CopyOnce,
  Crumb,
  DatePicker,
  Field,
  FieldGroup,
  Input,
  ListLoading,
  Page,
  PageHeader,
  SegmentedControl,
  Select,
  todayIso,
  type DatePreset,
} from '@aos/ui';
import { PLATFORM_CURRENCY } from '@aos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowRight, CircleCheck } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { FormError, issueFor } from '@/components/form-error';
import { ReasonField, reasonError } from '@/components/reason-field';
import { ErrorState, NoRecordsState } from '@/components/states';
import { adminChanges, adminKeys, plansQuery } from '@/lib/admin-api';
import { formatMoney, label } from '@/lib/format';

type Status = 'trial' | 'pilot' | 'active';

/** The corridor's two ends. Other countries are not offered yet (vision and scope, "Not now"). */
const COUNTRIES = ['NP', 'AU'] as const;
const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });

const END_PRESETS: DatePreset[] = [
  { label: 'In 14 days', days: 14 },
  { label: 'In 30 days', days: 30 },
  { label: 'In 60 days', days: 60 },
  { label: 'In 90 days', days: 90 },
];

interface Draft {
  organisationName: string;
  countryCode: string;
  branchName: string;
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
    ...(/^[A-Z]{2}$/.test(draft.countryCode) ? {} : { countryCode: 'Choose a country' }),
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

const crumbs = (
  <>
    <Crumb>
      <Link to="/tenants">Tenants</Link>
    </Crumb>
    <Crumb current>New tenant</Crumb>
  </>
);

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
  const reissue = useMutation({
    mutationFn: (organisationId: string) => adminChanges.reissueOwnerInvite(organisationId),
  });

  const set =
    <Key extends keyof Draft>(field: Key) =>
    (value: Draft[Key]) => {
      setDraft((current) => ({ ...current, [field]: value }));
    };
  const errors = checked ? localErrors(draft) : {};
  const error = (field: keyof Draft, path = `body.${field}`) =>
    errors[field] ?? issueFor(create.error, path);

  if (plans.isPending) {
    return (
      <Page crumbs={crumbs} width="narrow">
        <ListLoading rows={6} label="Loading plans" />
      </Page>
    );
  }
  if (plans.isError) {
    return (
      <Page crumbs={crumbs} width="narrow">
        <ErrorState error={plans.error} onRetry={() => void plans.refetch()} />
      </Page>
    );
  }
  if (plans.data.items.length === 0) {
    return (
      <Page crumbs={crumbs} width="narrow">
        <NoRecordsState
          title="No plans yet"
          description="A tenant needs a plan. Run the development seed, or add plans first."
        />
      </Page>
    );
  }

  if (create.isSuccess) {
    return (
      <Page crumbs={crumbs} width="narrow">
        <div className="grid gap-6">
          <div className="flex items-start gap-3">
            <CircleCheck aria-hidden="true" className="text-success mt-1 size-6 shrink-0" />
            <div>
              <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.02em]">
                {draft.organisationName} is set up
              </h1>
              <p className="text-muted-foreground mt-1.5 text-sm">
                {create.data.inviteUrl
                  ? 'Send the owner their invite. They set their own password and two-factor.'
                  : (reissue.data?.emailStatus ?? create.data.emailStatus) === 'queued'
                    ? 'The owner invitation is queued for email delivery. Reissue a fresh link if it does not arrive.'
                    : (reissue.data?.emailStatus ?? create.data.emailStatus) === 'accepted'
                      ? 'The owner invitation email was accepted for delivery.'
                      : 'Email delivery could not be confirmed. Reissue the owner invitation below.'}
              </p>
            </div>
          </div>
          {create.data.inviteUrl ? (
            <CopyOnce
              label="Owner invite link"
              recipient={draft.ownerEmail}
              value={create.data.inviteUrl}
            />
          ) : null}
          {!create.data.inviteUrl &&
          (reissue.data?.emailStatus ?? create.data.emailStatus) !== 'accepted' ? (
            <div className="grid gap-2">
              <Button
                variant="secondary"
                disabled={reissue.isPending}
                onClick={() => reissue.mutate(create.data.organisationId)}
              >
                {reissue.isPending ? 'Reissuing…' : 'Reissue owner invitation'}
              </Button>
              {reissue.isError ? <FormError error={reissue.error} /> : null}
            </div>
          ) : null}
          <div>
            <Button variant="secondary" asChild>
              <Link
                to="/tenants/$organisationId"
                params={{ organisationId: create.data.organisationId }}
              >
                Open the tenant
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      </Page>
    );
  }

  // We bill only by NPR invoice, so only NPR plans can be chosen.
  const nprPlans = plans.data.items.filter(
    (plan) => plan.active && plan.currency === PLATFORM_CURRENCY,
  );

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
    <Page crumbs={crumbs} width="narrow">
      <PageHeader
        title="New tenant"
        description="A consultancy, its first branch, a plan, and an invite for its owner."
      />
      <form noValidate onSubmit={submit} className="grid gap-8">
        <FieldGroup title="Consultancy" description="As it appears to the owner and on invoices.">
          <Field label="Consultancy name" error={error('organisationName')}>
            <Input
              placeholder="For example, Himalayan Education Consultancy"
              value={draft.organisationName}
              onChange={(event) => set('organisationName')(event.target.value)}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Country" error={error('countryCode')}>
              <Select
                value={draft.countryCode}
                onChange={set('countryCode')}
                options={COUNTRIES.map((code) => ({
                  value: code,
                  label: countryNames.of(code) ?? code,
                }))}
              />
            </Field>
            <Field label="First branch" error={error('branchName')}>
              <Input
                placeholder="For example: Head office"
                value={draft.branchName}
                onChange={(event) => set('branchName')(event.target.value)}
              />
            </Field>
          </div>
        </FieldGroup>

        <FieldGroup title="Plan" description="Billed by NPR invoice and bank transfer.">
          <Field label="Plan" error={error('planCode')}>
            <Select
              value={draft.planCode}
              onChange={set('planCode')}
              placeholder={nprPlans.length ? 'Choose a plan' : 'No plan priced in NPR'}
              disabled={nprPlans.length === 0}
              options={nprPlans.map((plan) => ({
                value: plan.code,
                label: plan.name,
                description: `${formatMoney(plan.priceMinorUnits, plan.currency)} per branch per ${plan.interval}`,
              }))}
            />
          </Field>
          <Field label="Start as" error={error('status')}>
            <SegmentedControl
              value={draft.status}
              onChange={set('status')}
              options={[
                { value: 'pilot', label: label('pilot') },
                { value: 'trial', label: label('trial') },
                { value: 'active', label: label('active') },
              ]}
            />
          </Field>
          {draft.status !== 'active' ? (
            <Field
              label={`${label(draft.status)} ends on`}
              error={error(
                'endsOn',
                draft.status === 'trial' ? 'body.trialEndsOn' : 'body.pilotEndsOn',
              )}
            >
              <DatePicker
                value={draft.endsOn}
                onChange={set('endsOn')}
                min={addDays(todayIso(), 1)}
                presets={END_PRESETS}
              />
            </Field>
          ) : null}
        </FieldGroup>

        <FieldGroup title="Owner" description="They receive the invite and set up everyone else.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Owner's name" error={error('ownerName')}>
              <Input
                placeholder={FIELD_EXAMPLES.personName}
                autoComplete="off"
                value={draft.ownerName}
                onChange={(event) => set('ownerName')(event.target.value)}
              />
            </Field>
            <Field label="Owner's email" error={error('ownerEmail')}>
              <Input
                placeholder={FIELD_EXAMPLES.email}
                type="email"
                autoComplete="off"
                value={draft.ownerEmail}
                onChange={(event) => set('ownerEmail')(event.target.value)}
              />
            </Field>
          </div>
        </FieldGroup>

        <FieldGroup title="Why" description="Every change in the portal is audited.">
          <ReasonField
            value={draft.reason}
            onChange={set('reason')}
            error={error('reason')}
            placeholder="For example: signed the pilot agreement on 6 December"
          />
        </FieldGroup>

        <FormError error={create.error} />
        <div className="bg-background/85 sticky bottom-0 -mx-4 flex justify-end gap-2 border-t px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 md:-mx-10 md:px-10">
          <Button variant="quiet" asChild>
            <Link to="/tenants">Cancel</Link>
          </Button>
          <Button type="submit" pending={create.isPending}>
            {create.isPending ? 'Creating tenant' : 'Create tenant'}
          </Button>
        </div>
      </form>
    </Page>
  );
}
