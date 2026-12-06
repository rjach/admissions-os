import {
  Avatar,
  Badge,
  Button,
  Combobox,
  Crumb,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  ListSkeleton,
  Page,
  PageHeader,
  SegmentedControl,
  Switch,
  toast,
  useDebouncedValue,
  type ComboboxOption,
} from '@aos/ui';
import { KNOWN_FEATURE_FLAGS, type FeatureFlag, type KnownFlagState } from '@aos/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Globe, Plus } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { FormError, issueFor } from '@/components/form-error';
import { LoadMore } from '@/components/load-more';
import { ReasonField, reasonError } from '@/components/reason-field';
import { ErrorState, NoRecordsState } from '@/components/states';
import {
  adminChanges,
  adminKeys,
  flagsQuery,
  knownFlagsQuery,
  tenantQuery,
  tenantsQuery,
} from '@/lib/admin-api';
import { formatDateTime } from '@/lib/format';

const FLAG_KEY_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z0-9_-]+)*$/;

/** What the dialog is about to set: one key, for everyone or one tenant, on or off. */
interface FlagDraft {
  key: string;
  organisationId: string | null;
  enabled: boolean;
  /** An existing flag is being switched; the key and scope are fixed. */
  existing: boolean;
}

/** The words for a key: a known feature's name, or the key itself. */
const flagName = (key: string) =>
  KNOWN_FEATURE_FLAGS.find((known) => known.key === key)?.labelEn ?? key;

/** A key typed by hand: lower case, spaces become underscores. */
const normaliseKey = (text: string) => text.trim().toLowerCase().replace(/\s+/g, '_');

function useTenantName(organisationId: string | null): string | undefined {
  const tenant = useQuery({
    ...tenantQuery(organisationId ?? ''),
    enabled: organisationId !== null,
  });
  return tenant.data?.organisation.name;
}

/** Pick a tenant by name. Searches the server as the person types. */
function TenantPicker({
  value,
  onChange,
  id,
  ...aria
}: {
  value: string | null;
  onChange: (organisationId: string | null) => void;
  id?: string;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}) {
  const [search, setSearch] = useState('');
  const settled = useDebouncedValue(search.trim());
  const tenants = useInfiniteQuery(tenantsQuery(settled));
  const chosenName = useTenantName(value);
  const options: ComboboxOption[] = (tenants.data?.pages[0]?.items ?? []).map((tenant) => ({
    value: tenant.id,
    label: tenant.name,
    description: `${tenant.countryCode} · ${tenant.planCode ?? 'No plan'}`,
    icon: <Avatar name={tenant.name} size="sm" shape="square" />,
  }));
  return (
    <Combobox
      {...(id ? { id } : {})}
      {...aria}
      value={value}
      onChange={onChange}
      options={options}
      onSearchChange={setSearch}
      loading={tenants.isFetching}
      selectedLabel={chosenName ?? 'Loading tenant'}
      placeholder="Choose a tenant"
      searchPlaceholder="Search tenants by name"
      emptyText="No tenant has that name"
    />
  );
}

/** The one place a flag is set, new or existing, so every change carries a reason. */
function FlagDialog({
  draft,
  onClose,
  keySuggestions,
}: {
  draft: FlagDraft | null;
  onClose: () => void;
  keySuggestions: string[];
}) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState<FlagDraft | null>(draft);
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const [lastDraft, setLastDraft] = useState(draft);
  if (draft !== lastDraft) {
    setLastDraft(draft);
    setValue(draft);
    setReason('');
    setChecked(false);
  }
  const setFlag = useMutation({
    mutationFn: adminChanges.setFlag,
    onSuccess: async (_result, body) => {
      const sent = body as { key: string; enabled: boolean };
      toast.success(`${flagName(sent.key)} turned ${sent.enabled ? 'on' : 'off'}`);
      await queryClient.invalidateQueries({ queryKey: adminKeys.allFlags });
      onClose();
    },
  });
  const tenantName = useTenantName(value?.organisationId ?? null);

  if (!value) return null;
  const current = value;
  const keyError =
    checked && !FLAG_KEY_PATTERN.test(current.key)
      ? 'A key such as ai.document_extraction'
      : issueFor(setFlag.error, 'body.key');
  const tenantError =
    checked && current.organisationId === ''
      ? 'Choose a tenant'
      : issueFor(setFlag.error, 'body.organisationId');
  const scopeWords = current.organisationId ? (tenantName ?? 'one tenant') : 'everyone';

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (!FLAG_KEY_PATTERN.test(current.key) || current.organisationId === '' || reasonError(reason))
      return;
    setFlag.mutate({
      key: current.key,
      enabled: current.enabled,
      reason,
      ...(current.organisationId ? { organisationId: current.organisationId } : {}),
    });
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !setFlag.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>
              {current.existing
                ? `Turn ${current.enabled ? 'on' : 'off'} ${flagName(current.key)}`
                : 'Set a feature flag'}
            </DialogTitle>
            <DialogDescription>
              {current.existing
                ? `For ${scopeWords}. Takes effect on the next request.`
                : 'A feature is on only when a flag turns it on and none turns it off. Off always wins.'}
            </DialogDescription>
          </DialogHeader>
          {current.existing ? null : (
            <>
              <Field
                label="Key"
                hint="AI kill switches are ai.<purpose>, for example ai.document_extraction."
                error={keyError}
              >
                <Combobox
                  value={current.key || null}
                  onChange={(key) => setValue({ ...current, key: key ?? '' })}
                  options={keySuggestions.map((key) => ({ value: key, label: key }))}
                  placeholder="Choose or type a key"
                  searchPlaceholder="Search keys or type a new one"
                  emptyText="No flag has that key yet"
                  allowCustom
                  normaliseCustom={normaliseKey}
                  className="[&_button]:font-mono [&_button]:text-[13px]"
                />
              </Field>
              <Field label="Applies to">
                <SegmentedControl
                  value={current.organisationId === null ? 'global' : 'tenant'}
                  onChange={(scope) =>
                    setValue({ ...current, organisationId: scope === 'global' ? null : '' })
                  }
                  options={[
                    { value: 'global', label: 'Everyone' },
                    { value: 'tenant', label: 'One tenant' },
                  ]}
                />
              </Field>
              {current.organisationId !== null ? (
                <Field label="Tenant" error={tenantError}>
                  <TenantPicker
                    value={current.organisationId || null}
                    onChange={(organisationId) =>
                      setValue({ ...current, organisationId: organisationId ?? '' })
                    }
                  />
                </Field>
              ) : null}
              <label className="bg-muted/60 flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2.5">
                <span className="grid gap-0.5">
                  <span className="text-[13px] font-medium">Turn on</span>
                  <span className="text-muted-foreground text-xs">
                    Leave off to stop the feature for {scopeWords}.
                  </span>
                </span>
                <Switch
                  checked={current.enabled}
                  onCheckedChange={(enabled) => setValue({ ...current, enabled })}
                />
              </label>
            </>
          )}
          <ReasonField
            value={reason}
            onChange={setReason}
            error={
              (checked ? reasonError(reason) : undefined) ?? issueFor(setFlag.error, 'body.reason')
            }
          />
          <FormError error={setFlag.error} />
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={setFlag.isPending}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={current.existing && !current.enabled ? 'destructive' : 'default'}
              pending={setFlag.isPending}
            >
              {current.existing ? `Turn ${current.enabled ? 'on' : 'off'}` : 'Save flag'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ScopeLabel({ organisationId }: { organisationId: string | null }) {
  const name = useTenantName(organisationId);
  if (!organisationId) {
    return (
      <span className="inline-flex items-center gap-1">
        <Globe aria-hidden="true" className="size-3" />
        Everyone
      </span>
    );
  }
  return (
    <Link
      to="/tenants/$organisationId"
      params={{ organisationId }}
      className="hover:text-foreground underline-offset-2 hover:underline"
    >
      {name ?? 'One tenant'}
    </Link>
  );
}

function FlagRow({
  flag,
  canManage,
  onToggle,
}: {
  flag: FeatureFlag;
  canManage: boolean;
  onToggle: (flag: FeatureFlag) => void;
}) {
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <code className="block truncate font-mono text-[13px]">{flag.key}</code>
        <p className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs">
          <ScopeLabel organisationId={flag.organisationId} />
          <span aria-hidden="true">·</span>
          <span>changed {formatDateTime(flag.updatedAt)} UTC</span>
        </p>
      </div>
      {canManage ? (
        <Switch
          checked={flag.enabled}
          aria-label={`${flag.key}: ${flag.enabled ? 'on' : 'off'}. Change`}
          onCheckedChange={() => onToggle(flag)}
        />
      ) : (
        <Badge tone={flag.enabled ? 'success' : 'neutral'} dot>
          {flag.enabled ? 'On' : 'Off'}
        </Badge>
      )}
    </li>
  );
}

/** What a feature's switches add up to, in words. */
function featureStatus(state: KnownFlagState, forTenant: boolean): { text: string; on: boolean } {
  if (!forTenant) {
    return state.global === true
      ? { text: 'On for everyone. Each tenant also needs its own switch on.', on: true }
      : { text: 'Off for everyone. No tenant can use it.', on: false };
  }
  if (state.effective === true) return { text: 'Runs for this tenant.', on: true };
  if (state.tenant === true) {
    return { text: 'On for this tenant, but off for everyone, so it does not run.', on: false };
  }
  return { text: 'Off for this tenant.', on: false };
}

/**
 * One switch per feature the product knows, for everyone or for one tenant.
 * Shown even before a flag was ever set, since a missing flag is off.
 */
function FeatureSwitches({
  organisationId,
  canManage,
  onToggle,
}: {
  organisationId?: string;
  canManage: boolean;
  onToggle: (key: string, enabled: boolean) => void;
}) {
  const known = useQuery(knownFlagsQuery(organisationId));
  if (known.isPending) return <ListSkeleton label="Loading features" />;
  if (known.isError) {
    return <ErrorState error={known.error} onRetry={() => void known.refetch()} />;
  }
  const forTenant = organisationId !== undefined;
  const rows = known.data.items.flatMap((state) => {
    const feature = KNOWN_FEATURE_FLAGS.find((candidate) => candidate.key === state.key);
    return feature ? [{ state, feature }] : [];
  });
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="feature-switches" className="mb-8 grid gap-2">
      <h2 id="feature-switches" className="text-sm font-medium">
        {forTenant ? 'Features for this tenant' : 'Features for everyone'}
      </h2>
      <ul className="bg-card shadow-raised divide-y rounded-lg">
        {rows.map(({ state, feature }) => {
          const switchedOn = (forTenant ? state.tenant : state.global) === true;
          const status = featureStatus(state, forTenant);
          return (
            <li key={feature.key} className="flex items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium">{feature.labelEn}</p>
                <p className="text-muted-foreground mt-0.5 text-xs leading-snug">
                  {feature.descriptionEn}
                </p>
                <p className="mt-2">
                  <Badge tone={status.on ? 'success' : 'neutral'} dot>
                    {status.text}
                  </Badge>
                </p>
              </div>
              {canManage ? (
                <Switch
                  checked={switchedOn}
                  aria-label={`${feature.labelEn} ${forTenant ? 'for this tenant' : 'for everyone'}: ${switchedOn ? 'on' : 'off'}. Change`}
                  onCheckedChange={() => onToggle(feature.key, !switchedOn)}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Feature flags and AI kill switches, for everyone or one tenant. */
export function FlagsScreen({
  organisationId,
  canManage,
}: {
  organisationId?: string;
  canManage: boolean;
}) {
  const flags = useInfiniteQuery(flagsQuery(organisationId));
  const tenantName = useTenantName(organisationId ?? null);
  const [draft, setDraft] = useState<FlagDraft | null>(null);
  const items = flags.data?.pages.flatMap((page) => page.items) ?? [];
  const keySuggestions = [
    ...new Set([
      ...KNOWN_FEATURE_FLAGS.map((known) => known.key),
      ...items.map((flag) => flag.key),
    ]),
  ].sort();

  const newFlag = canManage ? (
    <Button
      onClick={() =>
        setDraft({
          key: '',
          organisationId: organisationId ?? null,
          enabled: false,
          existing: false,
        })
      }
    >
      <Plus aria-hidden="true" />
      New flag
    </Button>
  ) : null;

  return (
    <Page
      crumbs={
        organisationId ? (
          <>
            <Crumb>
              <Link to="/flags">Feature flags</Link>
            </Crumb>
            <Crumb current>{tenantName ?? 'One tenant'}</Crumb>
          </>
        ) : (
          <Crumb current>Feature flags</Crumb>
        )
      }
    >
      <PageHeader
        title={organisationId ? `Flags for ${tenantName ?? 'this tenant'}` : 'Feature flags'}
        description={
          organisationId
            ? 'Flags set for this tenant only. Global flags apply too, and off always wins.'
            : 'Every flag and kill switch. A feature is on only when a flag turns it on and none turns it off.'
        }
        actions={newFlag}
      />
      <FeatureSwitches
        {...(organisationId ? { organisationId } : {})}
        canManage={canManage}
        onToggle={(key, enabled) =>
          setDraft({ key, organisationId: organisationId ?? null, enabled, existing: true })
        }
      />
      <h2 className="mb-2 text-sm font-medium">All flags</h2>
      {flags.isPending ? (
        <ListSkeleton label="Loading flags" />
      ) : flags.isError ? (
        <ErrorState error={flags.error} onRetry={() => void flags.refetch()} />
      ) : items.length === 0 ? (
        <NoRecordsState
          title="No flags yet"
          description="Flags you set appear here. A feature with no flag is off."
          action={newFlag}
        />
      ) : (
        <ul className="bg-card shadow-raised divide-y rounded-lg">
          {items.map((flag) => (
            <FlagRow
              key={flag.id}
              flag={flag}
              canManage={canManage}
              onToggle={(chosen) =>
                setDraft({
                  key: chosen.key,
                  organisationId: chosen.organisationId,
                  enabled: !chosen.enabled,
                  existing: true,
                })
              }
            />
          ))}
        </ul>
      )}
      <LoadMore
        hasMore={flags.hasNextPage}
        loading={flags.isFetchingNextPage}
        onLoad={() => void flags.fetchNextPage()}
      />
      <FlagDialog draft={draft} onClose={() => setDraft(null)} keySuggestions={keySuggestions} />
    </Page>
  );
}
