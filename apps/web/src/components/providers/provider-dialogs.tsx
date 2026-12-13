import {
  CreateProviderBodySchema,
  HttpsUrlSchema,
  RecordRegistrationCheckBodySchema,
  RegistrationCodeSchema,
  ShortTextSchema,
  UpdateProviderBodySchema,
  type CreateProviderBody,
  type Provider,
  type ProviderChannel,
  type ProviderRegistrationStatus,
  type RecordRegistrationCheckBody,
  type UpdateProviderBody,
} from '@aos/shared';
import {
  Button,
  ConfirmDialog,
  DialogBody,
  DatePicker,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FormMessage,
  Input,
  SegmentedControl,
  todayIso,
  toast,
  type DatePreset,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState, type ReactNode, type SubmitEvent } from 'react';
import { applicationFailureMessage, fieldIssues } from '@/lib/application-errors';
import { PROVIDER_CHANNEL_LABELS, REGISTRATION_STATUS_LABELS } from '@/lib/application-labels';
import { optionsOf } from '@/lib/labels';
import { createProvider, recordRegistrationCheck, updateProvider } from '@/lib/providers-actions';
import { providerKeys } from '@/lib/providers-api';

const CHANNELS = ['direct', 'aggregator'] as const satisfies readonly ProviderChannel[];
const STATUSES = [
  'registered',
  'not_registered',
] as const satisfies readonly ProviderRegistrationStatus[];

const TEXT_ERRORS = {
  name: 'Write the provider’s name as it appears on the register.',
  aggregatorName: 'Name the aggregator.',
  portalUrl: 'Use the full address, starting with https://',
  allocationNote: 'Keep the note to one short line.',
  englishMinimum:
    'Enter a short minimum score, such as IELTS 6.5, with its source and checked date.',
  englishMinimumSourceUrl: 'Use the provider’s https:// page for this requirement.',
  englishMinimumCheckedOn: 'Choose the day you checked the provider’s requirement.',
  agreementStartsOn: 'Record when the agreement starts.',
  agreementEndsOn: 'The agreement must end on or after its start.',
  registrationCode: 'Write the code as the register shows it: letters, digits, spaces and hyphens.',
  sourceUrl: 'Use the full address of the register page, starting with https://',
  checkedOn: 'Choose the day you read the register. It cannot be in the future.',
  note: 'Keep the note to one short line.',
} as const;

type FieldName = keyof typeof TEXT_ERRORS;
type Errors = Partial<Record<FieldName, string>>;

/** Our own sentence for each field the API refused; its text is never shown. */
function errorsFromServer(error: unknown): Errors {
  const errors: Errors = {};
  for (const field of Object.keys(fieldIssues(error))) {
    if (field in TEXT_ERRORS) errors[field as FieldName] = TEXT_ERRORS[field as FieldName];
  }
  return errors;
}

function useProviderRefresh() {
  const queryClient = useQueryClient();
  return (providerId?: string) =>
    Promise.all(
      [
        providerKeys.lists(),
        ...(providerId ? [providerKeys.detail(providerId), providerKeys.checks(providerId)] : []),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}

const AGREEMENT_PRESETS: readonly DatePreset[] = [{ label: 'Today', days: 0 }];
const END_PRESETS: readonly DatePreset[] = [
  { label: 'In 1 year', months: 12 },
  { label: 'In 2 years', months: 24 },
];

interface ProviderDraft {
  name: string;
  channel: ProviderChannel;
  aggregatorName: string;
  portalUrl: string;
  allocationNote: string;
  englishMinimum: string;
  englishMinimumSourceUrl: string;
  englishMinimumCheckedOn: string;
  agreementStartsOn: string;
  agreementEndsOn: string;
}

function draftOf(provider: Provider | undefined): ProviderDraft {
  return {
    name: provider?.name ?? '',
    channel: provider?.channel ?? 'direct',
    aggregatorName: provider?.aggregatorName ?? '',
    portalUrl: provider?.portalUrl ?? '',
    allocationNote: provider?.allocationNote ?? '',
    englishMinimum: provider?.englishMinimum ?? '',
    englishMinimumSourceUrl: provider?.englishMinimumSourceUrl ?? '',
    englishMinimumCheckedOn: provider?.englishMinimumCheckedOn ?? '',
    agreementStartsOn: provider?.agreementStartsOn ?? '',
    agreementEndsOn: provider?.agreementEndsOn ?? '',
  };
}

function draftErrors(draft: ProviderDraft): Errors {
  const errors: Errors = {};
  if (!ShortTextSchema.safeParse(draft.name).success) errors.name = TEXT_ERRORS.name;
  if (draft.channel === 'aggregator' && !ShortTextSchema.safeParse(draft.aggregatorName).success) {
    errors.aggregatorName = TEXT_ERRORS.aggregatorName;
  }
  if (draft.portalUrl.trim() !== '' && !HttpsUrlSchema.safeParse(draft.portalUrl.trim()).success) {
    errors.portalUrl = TEXT_ERRORS.portalUrl;
  }
  if (
    draft.allocationNote.trim() !== '' &&
    !ShortTextSchema.safeParse(draft.allocationNote).success
  ) {
    errors.allocationNote = TEXT_ERRORS.allocationNote;
  }
  if (
    draft.englishMinimum.trim() &&
    !ShortTextSchema.safeParse(draft.englishMinimum.trim()).success
  )
    errors.englishMinimum = TEXT_ERRORS.englishMinimum;
  if (
    draft.englishMinimum.trim() &&
    !HttpsUrlSchema.safeParse(draft.englishMinimumSourceUrl.trim()).success
  )
    errors.englishMinimumSourceUrl = TEXT_ERRORS.englishMinimumSourceUrl;
  if (draft.englishMinimum.trim() && !draft.englishMinimumCheckedOn)
    errors.englishMinimumCheckedOn = TEXT_ERRORS.englishMinimumCheckedOn;
  if (draft.agreementEndsOn && !draft.agreementStartsOn) {
    errors.agreementStartsOn = TEXT_ERRORS.agreementStartsOn;
  }
  if (
    draft.agreementEndsOn &&
    draft.agreementStartsOn &&
    draft.agreementEndsOn < draft.agreementStartsOn
  ) {
    errors.agreementEndsOn = TEXT_ERRORS.agreementEndsOn;
  }
  return errors;
}

const optional = (text: string) => (text.trim() === '' ? undefined : text.trim());

/** The schema's result, or null: the field checks above already told the person what to fix. */
function parsedOrNull<Value>(result: { success: true; data: Value } | { success: false }) {
  return result.success ? result.data : null;
}

function createBodyOf(draft: ProviderDraft): CreateProviderBody | null {
  const body = {
    name: draft.name.trim(),
    destinationCountry: 'AU' as const,
    channel: draft.channel,
    aggregatorName: draft.channel === 'aggregator' ? optional(draft.aggregatorName) : undefined,
    portalUrl: optional(draft.portalUrl),
    allocationNote: optional(draft.allocationNote),
    englishMinimum: optional(draft.englishMinimum),
    englishMinimumSourceUrl: optional(draft.englishMinimumSourceUrl),
    englishMinimumCheckedOn: optional(draft.englishMinimumCheckedOn),
    agreementStartsOn: optional(draft.agreementStartsOn),
    agreementEndsOn: optional(draft.agreementEndsOn),
  };
  // Leave out what is not set: the API refuses unknown and undefined-valued keys alike.
  return parsedOrNull(
    CreateProviderBodySchema.safeParse(
      Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined)),
    ),
  );
}

/** Sends only what changed. An emptied optional field is sent as null, which clears it. */
function updateBodyOf(
  provider: Provider,
  draft: ProviderDraft,
): UpdateProviderBody | 'unchanged' | null {
  const cleared = (text: string) => (text.trim() === '' ? null : text.trim());
  const candidates: Record<string, string | null> = {
    name: draft.name.trim(),
    channel: draft.channel,
    aggregatorName: draft.channel === 'aggregator' ? cleared(draft.aggregatorName) : null,
    portalUrl: cleared(draft.portalUrl),
    allocationNote: cleared(draft.allocationNote),
    englishMinimum: cleared(draft.englishMinimum),
    englishMinimumSourceUrl: draft.englishMinimum.trim()
      ? cleared(draft.englishMinimumSourceUrl)
      : null,
    englishMinimumCheckedOn: draft.englishMinimum.trim()
      ? cleared(draft.englishMinimumCheckedOn)
      : null,
    agreementStartsOn: cleared(draft.agreementStartsOn),
    agreementEndsOn: cleared(draft.agreementEndsOn),
  };
  const current: Record<string, string | null> = {
    name: provider.name,
    channel: provider.channel,
    aggregatorName: provider.aggregatorName,
    portalUrl: provider.portalUrl,
    allocationNote: provider.allocationNote,
    englishMinimum: provider.englishMinimum ?? null,
    englishMinimumSourceUrl: provider.englishMinimumSourceUrl ?? null,
    englishMinimumCheckedOn: provider.englishMinimumCheckedOn ?? null,
    agreementStartsOn: provider.agreementStartsOn,
    agreementEndsOn: provider.agreementEndsOn,
  };
  const changes = Object.fromEntries(
    Object.entries(candidates).filter(([key, value]) => value !== current[key]),
  );
  if (Object.keys(changes).length === 0) return 'unchanged';
  return parsedOrNull(UpdateProviderBodySchema.safeParse(changes));
}

function ProviderFields({
  draft,
  errors,
  onChange,
}: {
  draft: ProviderDraft;
  errors: Errors;
  onChange: (next: Partial<ProviderDraft>) => void;
}) {
  return (
    <DialogBody>
      <Field label="Name" error={errors.name}>
        <Input
          placeholder="Name as registered"
          autoComplete="off"
          value={draft.name}
          onChange={(event) => onChange({ name: event.target.value })}
        />
      </Field>
      <Field label="How you work with them">
        <SegmentedControl<ProviderChannel>
          aria-label="How you work with them"
          value={draft.channel}
          onChange={(channel) => onChange({ channel })}
          options={optionsOf(CHANNELS, PROVIDER_CHANNEL_LABELS)}
        />
      </Field>
      {draft.channel === 'aggregator' ? (
        <Field label="Aggregator" error={errors.aggregatorName}>
          <Input
            placeholder="Name of the aggregator"
            autoComplete="off"
            value={draft.aggregatorName}
            onChange={(event) => onChange({ aggregatorName: event.target.value })}
          />
        </Field>
      ) : null}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field
          label="Agreement starts"
          hint={draft.channel === 'aggregator' ? 'The aggregator agreement.' : undefined}
          error={errors.agreementStartsOn}
        >
          <DatePicker
            value={draft.agreementStartsOn}
            onChange={(agreementStartsOn) => onChange({ agreementStartsOn })}
            presets={AGREEMENT_PRESETS}
            placeholder="Not recorded"
          />
        </Field>
        <Field
          label="Agreement ends"
          hint="Leave empty if it has no end date."
          error={errors.agreementEndsOn}
          aside={
            draft.agreementEndsOn ? (
              <button
                type="button"
                className="text-primary-ink hover:underline"
                onClick={() => onChange({ agreementEndsOn: '' })}
              >
                Clear
              </button>
            ) : undefined
          }
        >
          <DatePicker
            value={draft.agreementEndsOn}
            onChange={(agreementEndsOn) => onChange({ agreementEndsOn })}
            {...(draft.agreementStartsOn ? { min: draft.agreementStartsOn } : {})}
            presets={END_PRESETS}
            placeholder="No end date"
          />
        </Field>
      </div>
      <Field
        label="Portal address"
        hint="Optional. Staff open it in their own browser; Admissions OS never signs in to it."
        error={errors.portalUrl}
      >
        <Input
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://"
          value={draft.portalUrl}
          onChange={(event) => onChange({ portalUrl: event.target.value })}
        />
      </Field>
      <Field
        label="Allocation note"
        hint="Optional. For example what the provider said about its visa allocation."
        error={errors.allocationNote}
      >
        <Input
          placeholder="What the provider said about allocation"
          autoComplete="off"
          value={draft.allocationNote}
          onChange={(event) => onChange({ allocationNote: event.target.value })}
        />
      </Field>
      <Field
        label="English minimum"
        hint="Optional. Enter the provider’s own minimum, such as IELTS 6.5 or PTE 58. This is separate from the visa minimum."
        error={errors.englishMinimum}
      >
        <Input
          placeholder="For example: IELTS 6.5"
          value={draft.englishMinimum}
          onChange={(event) => onChange({ englishMinimum: event.target.value })}
        />
      </Field>
      {draft.englishMinimum.trim() && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="English minimum source" error={errors.englishMinimumSourceUrl}>
            <Input
              type="url"
              value={draft.englishMinimumSourceUrl}
              onChange={(event) => onChange({ englishMinimumSourceUrl: event.target.value })}
              placeholder="https://"
            />
          </Field>
          <Field label="Checked on" error={errors.englishMinimumCheckedOn}>
            <DatePicker
              value={draft.englishMinimumCheckedOn}
              onChange={(englishMinimumCheckedOn) => onChange({ englishMinimumCheckedOn })}
              presets={CHECK_PRESETS}
              max={todayIso()}
            />
          </Field>
        </div>
      )}
    </DialogBody>
  );
}

function DialogShell({
  title,
  description,
  pending,
  onClose,
  onSubmit,
  submitLabel,
  pendingLabel,
  failure,
  children,
}: {
  title: string;
  description: string;
  pending: boolean;
  onClose: () => void;
  onSubmit: () => void;
  submitLabel: string;
  pendingLabel: string;
  failure: string | null;
  children: ReactNode;
}) {
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit();
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {children}
          {failure ? <FormMessage>{failure}</FormMessage> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" pending={pending}>
              {pending ? pendingLabel : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Adds a provider. Applications open once a registration check and an agreement are recorded. */
export function NewProviderDialog({ onClose }: { onClose: () => void }) {
  const refresh = useProviderRefresh();
  const navigate = useNavigate();
  const [draft, setDraft] = useState(() => draftOf(undefined));
  const [errors, setErrors] = useLiveErrors<Errors>({}, errorsNow, [draft]);
  const create = useMutation({
    mutationFn: (body: CreateProviderBody) => createProvider(body),
    onSuccess: async (result) => {
      toast.success('Provider added');
      await refresh();
      onClose();
      await navigate({ to: '/providers/$providerId', params: { providerId: result.providerId } });
    },
    onError: (error) => setErrors(errorsFromServer(error)),
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): Errors {
    return draftErrors(draft);
  }

  function submit() {
    const next = errorsNow();
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const body = createBodyOf(draft);
    if (body) create.mutate(body);
    else setErrors({ name: TEXT_ERRORS.name });
  }

  return (
    <DialogShell
      title="New provider"
      description="An institution in Australia you apply to. Applications open once a registration check and the agreement dates are recorded."
      pending={create.isPending}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Add provider"
      pendingLabel="Adding"
      failure={
        create.isError
          ? applicationFailureMessage(create.error, 'Could not add the provider. Try again.')
          : null
      }
    >
      <ProviderFields
        draft={draft}
        errors={errors}
        onChange={(next) => setDraft((previous) => ({ ...previous, ...next }))}
      />
    </DialogShell>
  );
}

/** Changes a provider's details and agreement dates. */
export function EditProviderDialog({
  provider,
  onClose,
}: {
  provider: Provider;
  onClose: () => void;
}) {
  const refresh = useProviderRefresh();
  const [draft, setDraft] = useState(() => draftOf(provider));
  const [errors, setErrors] = useLiveErrors<Errors>({}, errorsNow, [draft]);
  const save = useMutation({
    mutationFn: (body: UpdateProviderBody) => updateProvider(provider.id, body),
    onSuccess: async () => {
      toast.success('Provider changed');
      await refresh(provider.id);
      onClose();
    },
    onError: (error) => setErrors(errorsFromServer(error)),
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): Errors {
    return draftErrors(draft);
  }

  function submit() {
    const next = errorsNow();
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const body = updateBodyOf(provider, draft);
    if (body === 'unchanged') onClose();
    else if (body) save.mutate(body);
    else setErrors({ name: TEXT_ERRORS.name });
  }

  return (
    <DialogShell
      title={`Edit ${provider.name}`}
      description="Changes apply to new applications and submissions from now on."
      pending={save.isPending}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Save changes"
      pendingLabel="Saving"
      failure={
        save.isError
          ? applicationFailureMessage(save.error, 'Could not save the changes. Try again.')
          : null
      }
    >
      <ProviderFields
        draft={draft}
        errors={errors}
        onChange={(next) => setDraft((previous) => ({ ...previous, ...next }))}
      />
    </DialogShell>
  );
}

const CHECK_PRESETS: readonly DatePreset[] = [
  { label: 'Today', days: 0 },
  { label: 'Yesterday', days: -1 },
];

/**
 * Records what a person read on the official register. Admissions OS does
 * not read the register itself: the person opens it, reads it and records it.
 */
export function RecordCheckDialog({
  provider,
  onClose,
}: {
  provider: Provider;
  onClose: () => void;
}) {
  const refresh = useProviderRefresh();
  const today = todayIso();
  const [status, setStatus] = useState<ProviderRegistrationStatus>('registered');
  const [registrationCode, setRegistrationCode] = useState(
    provider.registration?.registrationCode ?? '',
  );
  const [sourceUrl, setSourceUrl] = useState('');
  const [checkedOn, setCheckedOn] = useState(today);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useLiveErrors<Errors>({}, errorsNow, [
    status,
    registrationCode,
    sourceUrl,
    checkedOn,
    note,
  ]);
  const record = useMutation({
    mutationFn: (body: RecordRegistrationCheckBody) => recordRegistrationCheck(provider.id, body),
    onSuccess: async (result) => {
      toast.success(result.isCurrent ? 'Check recorded' : 'Earlier check recorded as history');
      await refresh(provider.id);
      onClose();
    },
    onError: (error) => setErrors(errorsFromServer(error)),
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): Errors {
    const next: Errors = {};
    if (status === 'registered' && !RegistrationCodeSchema.safeParse(registrationCode).success) {
      next.registrationCode = TEXT_ERRORS.registrationCode;
    }
    if (!HttpsUrlSchema.safeParse(sourceUrl.trim()).success) next.sourceUrl = TEXT_ERRORS.sourceUrl;
    if (!checkedOn || checkedOn > today) next.checkedOn = TEXT_ERRORS.checkedOn;
    if (note.trim() !== '' && !ShortTextSchema.safeParse(note).success)
      next.note = TEXT_ERRORS.note;
    return next;
  }

  function submit() {
    const next = errorsNow();
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const body = parsedOrNull(
      RecordRegistrationCheckBodySchema.safeParse({
        status,
        sourceUrl: sourceUrl.trim(),
        checkedOn,
        ...(status === 'registered' ? { registrationCode } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    );
    if (body) record.mutate(body);
    else setErrors({ sourceUrl: TEXT_ERRORS.sourceUrl });
  }

  return (
    <DialogShell
      title="Record a registration check"
      description="Open the official register yourself, find this provider, and record what it says. Admissions OS does not read the register."
      pending={record.isPending}
      onClose={onClose}
      onSubmit={submit}
      submitLabel="Record check"
      pendingLabel="Recording"
      failure={
        record.isError
          ? applicationFailureMessage(record.error, 'Could not record the check. Try again.')
          : null
      }
    >
      <div className="grid gap-4">
        <Field label="What the register says">
          <SegmentedControl<ProviderRegistrationStatus>
            aria-label="What the register says"
            value={status}
            onChange={setStatus}
            options={optionsOf(STATUSES, REGISTRATION_STATUS_LABELS)}
          />
        </Field>
        {status === 'registered' ? (
          <Field
            label="Registration code"
            hint="As the register shows it."
            error={errors.registrationCode}
          >
            <Input
              placeholder="Code on the register"
              autoComplete="off"
              value={registrationCode}
              onChange={(event) => setRegistrationCode(event.target.value)}
            />
          </Field>
        ) : null}
        <Field label="Register page you read" error={errors.sourceUrl}>
          <Input
            type="url"
            inputMode="url"
            autoComplete="off"
            placeholder="https://"
            value={sourceUrl}
            onChange={(event) => setSourceUrl(event.target.value)}
          />
        </Field>
        <Field label="Day you read it" error={errors.checkedOn}>
          <DatePicker
            value={checkedOn}
            onChange={setCheckedOn}
            max={today}
            presets={CHECK_PRESETS}
          />
        </Field>
        <Field label="Note" hint="Optional." error={errors.note}>
          <Input
            placeholder="Anything colleagues should know"
            autoComplete="off"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </Field>
      </div>
    </DialogShell>
  );
}

/** Archives or restores a provider. Archiving stops new applications; existing ones carry on. */
export function ArchiveProviderDialog({
  provider,
  onClose,
}: {
  provider: Provider;
  onClose: () => void;
}) {
  const refresh = useProviderRefresh();
  const restoring = provider.archived;
  const change = useMutation({
    mutationFn: () => updateProvider(provider.id, { archived: !restoring }),
    onSuccess: async () => {
      toast.success(restoring ? 'Provider restored' : 'Provider archived');
      await refresh(provider.id);
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={restoring ? `Restore ${provider.name}?` : `Archive ${provider.name}?`}
      description={
        restoring
          ? 'The provider can take new applications again once its registration check and agreement are in order.'
          : 'No new application can be started or submitted to this provider. Applications already under way are not changed.'
      }
      confirmLabel={restoring ? 'Restore' : 'Archive'}
      pendingLabel={restoring ? 'Restoring' : 'Archiving'}
      tone={restoring ? 'default' : 'destructive'}
      pending={change.isPending}
      onConfirm={() => change.mutate()}
    >
      {change.isError ? (
        <FormMessage>
          {applicationFailureMessage(change.error, 'Could not change the provider. Try again.')}
        </FormMessage>
      ) : null}
    </ConfirmDialog>
  );
}
