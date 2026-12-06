import type { FeatureFlag } from '@aos/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { Field } from '@/components/field';
import { FormError, issueFor } from '@/components/form-error';
import { LoadMore } from '@/components/load-more';
import { PageHeader, Section } from '@/components/page';
import { ReasonField, reasonError } from '@/components/reason-field';
import { ErrorState, NoRecordsState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { ListSkeleton } from '@/components/ui/skeleton';
import { adminChanges, adminKeys, flagsQuery } from '@/lib/admin-api';
import { formatDateTime, label } from '@/lib/format';

const FLAG_KEY_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z0-9_-]+)*$/;

interface FlagDraft {
  key: string;
  organisationId: string;
  enabled: boolean;
  reason: string;
}

/**
 * The one form that sets a flag, new or existing. A row's "Turn off" fills it
 * in, so every change goes through the same reason field.
 */
function SetFlagForm({
  draft,
  onChange,
  canManage,
}: {
  draft: FlagDraft;
  onChange: (draft: FlagDraft) => void;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const [checked, setChecked] = useState(false);
  const setFlag = useMutation({
    mutationFn: adminChanges.setFlag,
    onSuccess: async () => {
      setChecked(false);
      onChange({ ...draft, reason: '' });
      await queryClient.invalidateQueries({ queryKey: adminKeys.allFlags });
    },
  });
  if (!canManage) return null;
  const keyError =
    checked && !FLAG_KEY_PATTERN.test(draft.key)
      ? 'A key such as ai.document_extraction'
      : undefined;
  const organisationError =
    checked && draft.organisationId && !/^[0-9a-f]{24}$/.test(draft.organisationId)
      ? 'A 24-character tenant ID'
      : undefined;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    const invalid =
      !FLAG_KEY_PATTERN.test(draft.key) ||
      (draft.organisationId !== '' && !/^[0-9a-f]{24}$/.test(draft.organisationId)) ||
      reasonError(draft.reason);
    if (invalid) return;
    setFlag.mutate({
      key: draft.key,
      enabled: draft.enabled,
      reason: draft.reason,
      ...(draft.organisationId ? { organisationId: draft.organisationId } : {}),
    });
  }

  return (
    <Section title="Set a flag">
      <form noValidate onSubmit={submit} className="space-y-3">
        <Field
          label="Key"
          hint="AI kill switches are ai.<purpose>, for example ai.document_extraction."
          error={keyError ?? issueFor(setFlag.error, 'body.key')}
        >
          <Input
            value={draft.key}
            onChange={(event) => {
              onChange({ ...draft, key: event.target.value.trim() });
            }}
          />
        </Field>
        <Field
          label="Tenant ID"
          hint="Leave empty for everyone. Off always wins: a tenant flag that is off stops the feature for that tenant."
          error={organisationError ?? issueFor(setFlag.error, 'body.organisationId')}
        >
          <Input
            value={draft.organisationId}
            onChange={(event) => {
              onChange({ ...draft, organisationId: event.target.value.trim() });
            }}
          />
        </Field>
        <Field label="State">
          <Select
            value={draft.enabled ? 'on' : 'off'}
            onChange={(event) => {
              onChange({ ...draft, enabled: event.target.value === 'on' });
            }}
          >
            <option value="on">On</option>
            <option value="off">Off</option>
          </Select>
        </Field>
        <ReasonField
          value={draft.reason}
          onChange={(reason) => {
            onChange({ ...draft, reason });
          }}
          error={checked ? reasonError(draft.reason) : undefined}
        />
        <FormError error={setFlag.error} />
        {setFlag.isSuccess ? (
          <p role="status" className="text-sm font-medium">
            Saved.
          </p>
        ) : null}
        <Button type="submit" disabled={setFlag.isPending}>
          {setFlag.isPending ? 'Saving' : 'Save flag'}
        </Button>
      </form>
    </Section>
  );
}

function FlagRow({
  flag,
  onEdit,
  canManage,
}: {
  flag: FeatureFlag;
  onEdit: (flag: FeatureFlag) => void;
  canManage: boolean;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 p-3">
      <div>
        <code className="text-sm">{flag.key}</code>
        <p className="text-muted-foreground text-xs">
          {flag.organisationId ? `Tenant ${flag.organisationId}` : label('global')} · changed{' '}
          {formatDateTime(flag.updatedAt)} UTC
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Badge tone={flag.enabled ? 'strong' : 'warning'}>{flag.enabled ? 'On' : 'Off'}</Badge>
        {canManage ? (
          <Button
            variant="outline"
            onClick={() => {
              onEdit(flag);
            }}
          >
            {flag.enabled ? 'Turn off' : 'Turn on'}
          </Button>
        ) : null}
      </div>
    </li>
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
  const [draft, setDraft] = useState<FlagDraft>({
    key: '',
    organisationId: organisationId ?? '',
    enabled: false,
    reason: '',
  });
  const items = flags.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <>
      <PageHeader
        title="Feature flags"
        description={
          organisationId
            ? `Flags for tenant ${organisationId}. Global flags apply too.`
            : 'Every flag and kill switch. A feature is on only when a flag turns it on and none turns it off.'
        }
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div>
          {flags.isPending ? (
            <ListSkeleton label="Loading flags" />
          ) : flags.isError ? (
            <ErrorState error={flags.error} onRetry={() => void flags.refetch()} />
          ) : items.length === 0 ? (
            <NoRecordsState
              title="No flags yet"
              description="Flags you set appear here. A feature with no flag is off."
            />
          ) : (
            <ul className="divide-y rounded-lg border">
              {items.map((flag) => (
                <FlagRow
                  key={flag.id}
                  flag={flag}
                  canManage={canManage}
                  onEdit={(chosen) => {
                    setDraft({
                      key: chosen.key,
                      organisationId: chosen.organisationId ?? '',
                      enabled: !chosen.enabled,
                      reason: '',
                    });
                  }}
                />
              ))}
            </ul>
          )}
          <LoadMore
            hasMore={flags.hasNextPage}
            loading={flags.isFetchingNextPage}
            onLoad={() => void flags.fetchNextPage()}
          />
        </div>
        <SetFlagForm draft={draft} onChange={setDraft} canManage={canManage} />
      </div>
    </>
  );
}
