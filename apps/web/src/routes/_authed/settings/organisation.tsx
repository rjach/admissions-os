import {
  can,
  PAYMENT_INSTRUCTIONS_MAX_LENGTH,
  UpdateOrganisationBodySchema,
  type OrganisationSettings,
} from '@aos/shared';
import {
  Button,
  Crumb,
  DescriptionList,
  Field,
  FormMessage,
  Input,
  Page,
  PageHeader,
  Section,
  Textarea,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { PageLoading, PageError, PageNoAccess } from '@/components/page-states';
import { ApiError } from '@/lib/api-client';
import { organisationKeys, organisationQueryOptions } from '@/lib/organisation-api';
import { updateOrganisation } from '@/lib/organisation-actions';
import { failureSentence } from '@/lib/restricted-errors';
import { pageHead } from '@/lib/page-title';

const crumbs = (
  <>
    <Crumb>Settings</Crumb>
    <Crumb current>Organisation</Crumb>
  </>
);

export const Route = createFileRoute('/_authed/settings/organisation')({
  head: () => pageHead('Organisation', 'Settings'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    if (!can(context.session.role, 'organisation.read')) return;
    await context.queryClient.query(organisationQueryOptions);
  },
  pendingComponent: () => (
    <PageLoading crumbs={crumbs} label="Loading the organisation" width="narrow" />
  ),
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} width="narrow" />,
  component: OrganisationScreen,
});

function OrganisationScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'organisation.read')) return <PageNoAccess crumbs={crumbs} />;
  return <OrganisationBody canUpdate={can(role, 'organisation.update')} />;
}

function OrganisationBody({ canUpdate }: { canUpdate: boolean }) {
  const { data: organisation } = useSuspenseQuery(organisationQueryOptions);
  return (
    <Page crumbs={crumbs} width="narrow">
      <PageHeader
        title="Organisation"
        description="How your consultancy is registered with its regulator, and how students pay you. Only the owner can change it."
      />
      {canUpdate ? (
        <OrganisationForm organisation={organisation} />
      ) : (
        <Section title="Registration">
          <DescriptionList items={factsOf(organisation)} />
        </Section>
      )}
    </Page>
  );
}

const NOT_SET = 'Not set yet';

function factsOf(organisation: OrganisationSettings) {
  return [
    { label: 'Trading name', value: organisation.name },
    { label: 'Legal name', value: organisation.legalName ?? NOT_SET },
    { label: 'Licence number', value: organisation.licenceNumber ?? NOT_SET },
    { label: 'VAT number (PAN)', value: organisation.vatNumber ?? NOT_SET },
    {
      label: 'Payment instructions',
      value: organisation.paymentInstructions ? (
        <span className="font-normal whitespace-pre-wrap">{organisation.paymentInstructions}</span>
      ) : (
        NOT_SET
      ),
    },
  ];
}

interface RegistrationErrors {
  legalName?: string;
  licenceNumber?: string;
  vatNumber?: string;
  paymentInstructions?: string;
}

const PAYMENT_INSTRUCTIONS_HINT =
  'Students see this on the payments page of the student portal. Say how to pay your consultancy: the bank, the account name and number, and what to write as the reference. Bank or digital channels only. Do not ask for cash. Plain text.';

const VAT_HINT =
  'VAT is added to invoices only when a VAT number is set. Leave it empty if you are not registered for VAT.';

/** Whether the VAT number reads as the API accepts it: letters, digits and hyphens, short. */
function vatNumberIsValid(vatNumber: string): boolean {
  return UpdateOrganisationBodySchema.shape.vatNumber.safeParse(vatNumber).success;
}

/** The sentence for a save the API refused. */
function saveFailureText(error: unknown): string {
  if (
    error instanceof ApiError &&
    error.issues?.some((issue) => issue.path === 'body.paymentInstructions')
  ) {
    return 'The payment instructions use wording we never show students: a promised outcome, a prediction, or a judgement on whether a document or a person is genuine. Say only how to pay.';
  }
  return failureSentence(error, 'Could not save. Check your connection and try again.');
}

function OrganisationForm({ organisation }: { organisation: OrganisationSettings }) {
  const queryClient = useQueryClient();
  const [legalName, setLegalName] = useState(organisation.legalName ?? '');
  const [licenceNumber, setLicenceNumber] = useState(organisation.licenceNumber ?? '');
  const [vatNumber, setVatNumber] = useState(organisation.vatNumber ?? '');
  // Sent only when it changed: an empty field clears it with null.
  const vatChanged = vatNumber.trim() !== (organisation.vatNumber ?? '');
  const [paymentInstructions, setPaymentInstructions] = useState(
    organisation.paymentInstructions ?? '',
  );
  // Like the VAT number: sent only when it changed, and an empty field clears it with null.
  const instructionsChanged =
    paymentInstructions.trim() !== (organisation.paymentInstructions ?? '');
  const [fieldErrors, setFieldErrors] = useLiveErrors<RegistrationErrors>({}, errorsNow, [
    legalName,
    licenceNumber,
    vatNumber,
    paymentInstructions,
  ]);
  const unchanged =
    legalName.trim() === (organisation.legalName ?? '') &&
    licenceNumber.trim() === (organisation.licenceNumber ?? '') &&
    !vatChanged &&
    !instructionsChanged;
  const save = useMutation({
    mutationFn: () =>
      updateOrganisation({
        legalName: legalName.trim(),
        licenceNumber: licenceNumber.trim(),
        ...(vatChanged ? { vatNumber: vatNumber.trim() || null } : {}),
        ...(instructionsChanged ? { paymentInstructions: paymentInstructions.trim() || null } : {}),
      }),
    onSuccess: async () => {
      toast.success('Organisation saved');
      await queryClient.invalidateQueries({ queryKey: organisationKeys.settings() });
    },
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): RegistrationErrors {
    const errors: RegistrationErrors = {};
    if (!legalName.trim()) errors.legalName = 'Enter the name as registered.';
    if (!licenceNumber.trim())
      errors.licenceNumber = 'Enter the licence number from your regulator.';
    if (vatNumber.trim() && !vatNumberIsValid(vatNumber)) {
      errors.vatNumber = 'Use letters, digits and hyphens only, as registered.';
    }
    if (paymentInstructions.trim().length > PAYMENT_INSTRUCTIONS_MAX_LENGTH) {
      errors.paymentInstructions = `Keep the instructions under ${String(PAYMENT_INSTRUCTIONS_MAX_LENGTH)} characters.`;
    }
    return errors;
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = errorsNow();
    setFieldErrors(errors);
    if (Object.values(errors).some(Boolean)) return;
    save.mutate();
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="bg-card shadow-raised grid gap-5 rounded-lg p-4 sm:p-6"
    >
      <Field
        label="Trading name"
        hint="Set when the organisation was created. Ask support to change it."
      >
        <Input value={organisation.name} readOnly disabled />
      </Field>
      <Field label="Legal name" hint="Exactly as registered." error={fieldErrors.legalName}>
        <Input
          placeholder="Name as registered"
          autoComplete="organization"
          value={legalName}
          onChange={(event) => setLegalName(event.target.value)}
        />
      </Field>
      <Field
        label="Licence number"
        hint="As printed on your licence."
        error={fieldErrors.licenceNumber}
      >
        <Input
          placeholder="Number on your licence"
          autoComplete="off"
          spellCheck={false}
          value={licenceNumber}
          onChange={(event) => setLicenceNumber(event.target.value)}
        />
      </Field>
      <Field label="VAT number (PAN)" hint={VAT_HINT} error={fieldErrors.vatNumber}>
        <Input
          placeholder="Number on your PAN certificate"
          autoComplete="off"
          spellCheck={false}
          value={vatNumber}
          onChange={(event) => setVatNumber(event.target.value)}
        />
      </Field>
      <Field
        label="Payment instructions"
        hint={PAYMENT_INSTRUCTIONS_HINT}
        error={fieldErrors.paymentInstructions}
      >
        <Textarea
          placeholder="Bank, account name and number, and the reference to use"
          rows={5}
          value={paymentInstructions}
          onChange={(event) => setPaymentInstructions(event.target.value)}
        />
      </Field>
      {save.isError ? <FormMessage>{saveFailureText(save.error)}</FormMessage> : null}
      <div className="flex justify-end">
        <Button type="submit" pending={save.isPending} disabled={unchanged}>
          {save.isPending ? 'Saving' : 'Save'}
        </Button>
      </div>
    </form>
  );
}
