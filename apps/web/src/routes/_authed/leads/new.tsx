import {
  can,
  EmailSchema,
  FullNameSchema,
  LEAD_SOURCES,
  PhoneSchema,
  STUDY_LEVELS,
  type CreateLeadBody,
  type Role,
} from '@aos/shared';
import {
  FIELD_EXAMPLES,
  Button,
  Crumb,
  Field,
  FieldGroup,
  FormMessage,
  Input,
  Page,
  PageHeader,
  Select,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { PageLoading, PageNoAccess } from '@/components/page-states';
import { BranchSelect, IntakePicker, MemberPicker } from '@/components/pickers';
import { ApiError } from '@/lib/api-client';
import { LEAD_SOURCE_LABELS, optionsOf, STUDY_LEVEL_LABELS } from '@/lib/labels';
import { leadKeys } from '@/lib/leads-api';
import { createLead } from '@/lib/leads-actions';
import { directoryQueryOptions } from '@/lib/members-api';
import { branchPickerQueryOptions } from '@/lib/organisation-api';
import { homeKeys } from '@/lib/home-api';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { failureSentence } from '@/lib/restricted-errors';
import { pageHead } from '@/lib/page-title';

const crumbs = (
  <>
    <Crumb>
      <Link to="/leads">Leads</Link>
    </Crumb>
    <Crumb current>New enquiry</Crumb>
  </>
);

/** Roles that can own a lead. A front desk takes the enquiry; a counsellor follows it up. */
const LEAD_OWNER_ROLES: readonly Role[] = ['owner', 'branch_manager', 'counsellor'];

export const Route = createFileRoute('/_authed/leads/new')({
  head: () => pageHead('New enquiry', 'Leads'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    if (!can(context.session.role, 'lead.create')) return;
    void context.queryClient.query(directoryQueryOptions).catch(ignorePrefetchFailure);
    await context.queryClient.query(branchPickerQueryOptions);
  },
  pendingComponent: () => <PageLoading crumbs={crumbs} label="Loading the form" width="narrow" />,
  component: NewLeadScreen,
});

function NewLeadScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'lead.create')) return <PageNoAccess crumbs={crumbs} />;
  return <NewLeadForm role={role} />;
}

interface LeadForm {
  fullName: string;
  phone: string;
  email: string;
  source: CreateLeadBody['source'];
  branchId: string;
  ownerMemberId: string | null;
  preferredIntake: string | null;
  levelSought: CreateLeadBody['levelSought'] | '';
}

type LeadErrors = Partial<Record<'fullName' | 'phone' | 'email' | 'branchId', string>>;

function validate(form: LeadForm): LeadErrors {
  const errors: LeadErrors = {};
  if (!FullNameSchema.safeParse(form.fullName).success) errors.fullName = 'Enter their name.';
  if (!PhoneSchema.safeParse(form.phone).success) {
    errors.phone = 'Enter a phone number, with the country code if it is not Nepali.';
  }
  if (form.email.trim() && !EmailSchema.safeParse(form.email.trim()).success) {
    errors.email = 'Enter a valid email address, or leave it empty.';
  }
  if (!form.branchId) errors.branchId = 'Choose the branch that took the enquiry.';
  return errors;
}

function bodyOf(form: LeadForm): CreateLeadBody {
  const body: CreateLeadBody = {
    fullName: form.fullName,
    phone: form.phone,
    source: form.source,
    branchId: form.branchId,
    // Australia is the only destination in Release 1 (docs/00-vision-and-scope.md).
    destinationCountry: 'AU',
  };
  if (form.email.trim()) body.email = form.email.trim();
  if (form.ownerMemberId) body.ownerMemberId = form.ownerMemberId;
  if (form.preferredIntake) body.preferredIntake = form.preferredIntake;
  if (form.levelSought) body.levelSought = form.levelSought;
  return body;
}

function failureMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'not_found') {
    return 'You do not work in that branch, or the person chosen is no longer active. Choose again.';
  }
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'Another enquiry with this phone number was recorded a moment ago. Search the leads list for it.';
  }
  if (error instanceof ApiError && error.code === 'invalid_input') {
    return 'Some details are not in the expected form. Check them and try again.';
  }
  return failureSentence(
    error,
    'Could not record the enquiry. Check your connection and try again.',
  );
}

const SOURCE_OPTIONS = optionsOf(LEAD_SOURCES, LEAD_SOURCE_LABELS);
const LEVEL_OPTIONS = optionsOf(STUDY_LEVELS, STUDY_LEVEL_LABELS);

function NewLeadForm({ role }: { role: Role }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<LeadForm>({
    fullName: '',
    phone: '',
    email: '',
    source: 'walk_in',
    branchId: '',
    ownerMemberId: null,
    preferredIntake: null,
    levelSought: '',
  });
  const [fieldErrors, setFieldErrors] = useLiveErrors<LeadErrors>({}, errorsNow, [form]);
  const [hiddenDuplicate, setHiddenDuplicate] = useState(false);
  const set = <Key extends keyof LeadForm>(key: Key, value: LeadForm[Key]) =>
    setForm((previous) => ({ ...previous, [key]: value }));

  const create = useMutation({
    mutationFn: () => createLead(bodyOf(form)),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: leadKeys.lists() }),
        queryClient.invalidateQueries({ queryKey: leadKeys.boards() }),
        queryClient.invalidateQueries({ queryKey: homeKeys.dashboard() }),
      ]);
      if (!result.created && !result.visible) {
        // Duplicates merge, never fork: the number is known, in a lead this person cannot open.
        setHiddenDuplicate(true);
        return;
      }
      toast.success(result.created ? 'Enquiry recorded' : 'This number is already an enquiry', {
        ...(result.created
          ? {}
          : { description: 'Opened the existing lead instead of a new one.' }),
      });
      await navigate({ to: '/leads/$leadId', params: { leadId: result.leadId } });
    },
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): LeadErrors {
    return validate(form);
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = errorsNow();
    setFieldErrors(errors);
    setHiddenDuplicate(false);
    if (Object.keys(errors).length > 0) return;
    create.mutate();
  }

  const canAssign = can(role, 'lead.assign');

  return (
    <Page crumbs={crumbs} width="narrow">
      <PageHeader
        title="New enquiry"
        description="A walk-in or a phone call. If the phone number is already known, the existing lead opens instead of a new one."
      />
      <form noValidate onSubmit={handleSubmit} className="grid gap-6">
        <div className="bg-card shadow-raised grid gap-6 rounded-lg p-4 sm:p-6">
          <FieldGroup title="Who" description="As they gave it.">
            <Field label="Full name" error={fieldErrors.fullName}>
              <Input
                placeholder={FIELD_EXAMPLES.personName}
                autoComplete="off"
                value={form.fullName}
                onChange={(event) => set('fullName', event.target.value)}
              />
            </Field>
            <Field label="Phone" error={fieldErrors.phone}>
              <Input
                placeholder={FIELD_EXAMPLES.phone}
                type="tel"
                inputMode="tel"
                autoComplete="off"
                value={form.phone}
                onChange={(event) => set('phone', event.target.value)}
              />
            </Field>
            <Field label="Email" aside="Optional" error={fieldErrors.email}>
              <Input
                placeholder={FIELD_EXAMPLES.email}
                type="email"
                autoComplete="off"
                value={form.email}
                onChange={(event) => set('email', event.target.value)}
              />
            </Field>
          </FieldGroup>
          <FieldGroup
            title="Where from"
            description="How the enquiry reached you, and which office took it."
          >
            <Field label="Source">
              <Select
                value={form.source}
                onChange={(source) => set('source', source)}
                options={SOURCE_OPTIONS}
              />
            </Field>
            <Field label="Branch" error={fieldErrors.branchId}>
              <BranchSelect
                value={form.branchId}
                onChange={(branchId) => set('branchId', branchId)}
              />
            </Field>
            {canAssign ? (
              <Field
                label="Owner"
                aside="Optional"
                hint="The counsellor who follows it up. Leave empty to assign later."
              >
                <MemberPicker
                  value={form.ownerMemberId}
                  onChange={(ownerMemberId) => set('ownerMemberId', ownerMemberId)}
                  roles={LEAD_OWNER_ROLES}
                  placeholder="Unassigned"
                  clearable
                />
              </Field>
            ) : null}
          </FieldGroup>
          <FieldGroup
            title="Interest"
            description="What they asked about. Destination is Australia."
          >
            <Field label="Level of study" aside="Optional">
              <Select
                value={form.levelSought ?? ''}
                onChange={(levelSought) => set('levelSought', levelSought)}
                options={LEVEL_OPTIONS}
                placeholder="Not discussed yet"
              />
            </Field>
            <Field label="Preferred intake" aside="Optional">
              <IntakePicker
                value={form.preferredIntake}
                onChange={(preferredIntake) => set('preferredIntake', preferredIntake)}
                placeholder="Not discussed yet"
              />
            </Field>
          </FieldGroup>
        </div>
        {hiddenDuplicate ? (
          <FormMessage>
            This phone number already belongs to an enquiry that you cannot open. Ask your branch
            manager to look it up.
          </FormMessage>
        ) : null}
        {create.isError ? <FormMessage>{failureMessage(create.error)}</FormMessage> : null}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" asChild>
            <Link to="/leads">Cancel</Link>
          </Button>
          <Button type="submit" pending={create.isPending}>
            {create.isPending ? 'Recording enquiry' : 'Record enquiry'}
          </Button>
        </div>
      </form>
    </Page>
  );
}
