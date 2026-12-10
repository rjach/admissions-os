import {
  EmailDomainSchema,
  MAX_ALLOWED_EMAIL_DOMAINS,
  STAFF_IDLE_TIMEOUT_HOURS_OPTIONS,
  type SecuritySettings,
  type StaffIdleTimeoutHours,
} from '@aos/shared';
import { Button, Field, FormMessage, Input, Select, toast, type SelectOption } from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { useState, type KeyboardEvent, type SubmitEvent } from 'react';
import { ApiError } from '@/lib/api-client';
import { restrictionMessage } from '@/lib/restricted-errors';
import { updateSecuritySettings } from '@/lib/security-actions';
import { securityKeys } from '@/lib/security-api';

type HoursValue = `${StaffIdleTimeoutHours}`;

function hoursLabel(hours: StaffIdleTimeoutHours, defaultHours: StaffIdleTimeoutHours): string {
  const text = hours === 1 ? '1 hour' : `${String(hours)} hours`;
  return hours === defaultHours ? `${text} (the default and the longest)` : text;
}

function hoursOptions(defaultHours: StaffIdleTimeoutHours): SelectOption<HoursValue>[] {
  return STAFF_IDLE_TIMEOUT_HOURS_OPTIONS.map((hours) => ({
    value: `${hours}`,
    label: hoursLabel(hours, defaultHours),
  }));
}

function hoursOf(value: HoursValue): StaffIdleTimeoutHours {
  return STAFF_IDLE_TIMEOUT_HOURS_OPTIONS.find((hours) => `${hours}` === value) ?? 12;
}

/**
 * Free email providers anyone can sign up to. Listing one would let an invite
 * go to anybody, so the form refuses these. A short list, not a complete one:
 * the hint under the field says the rule for the rest. The API does not check it.
 */
const FREE_EMAIL_DOMAINS: readonly string[] = [
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
  'aol.com',
];

const FREE_PROVIDER_HINT =
  'Do not add gmail.com or other free email providers: anyone with an address there could be invited.';

/**
 * Checks a domain typed into the list.
 *
 * @returns The domain as stored (trimmed, lower case), or the sentence saying why not
 */
export function checkDomain(
  typed: string,
  listed: readonly string[],
): { ok: true; domain: string } | { ok: false; error: string } {
  const parsed = EmailDomainSchema.safeParse(typed);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Enter a domain such as consultancy.com.np, without @, * or https://.',
    };
  }
  if (FREE_EMAIL_DOMAINS.includes(parsed.data)) {
    return {
      ok: false,
      error: `${parsed.data} is a free email provider: anyone with an address there could be invited. Add your consultancy’s own domain.`,
    };
  }
  if (listed.includes(parsed.data)) return { ok: false, error: 'This domain is already listed.' };
  if (listed.length >= MAX_ALLOWED_EMAIL_DOMAINS) {
    return {
      ok: false,
      error: `You can list up to ${String(MAX_ALLOWED_EMAIL_DOMAINS)} domains. Remove one first.`,
    };
  }
  return { ok: true, domain: parsed.data };
}

function saveFailureText(error: unknown): string {
  const restriction = restrictionMessage(error);
  if (restriction) return restriction;
  if (error instanceof ApiError && error.code === 'invalid_input') {
    return 'One of the domains or the timeout was not accepted. Check them and try again.';
  }
  return 'Could not save. Check your connection and try again.';
}

function DomainList({
  domains,
  onRemove,
}: {
  domains: readonly string[];
  onRemove: (domain: string) => void;
}) {
  if (domains.length === 0) {
    return (
      <p className="text-muted-foreground text-[13px]">
        No domains listed. Invites can go to any email address.
      </p>
    );
  }
  return (
    <ul aria-label="Allowed email domains" className="flex flex-wrap gap-2">
      {domains.map((domain) => (
        <li
          key={domain}
          className="bg-muted flex items-center gap-1 rounded-full py-0.5 pr-0.5 pl-3 text-[13px]"
        >
          <span className="break-all">{domain}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="rounded-full"
            aria-label={`Remove ${domain}`}
            onClick={() => onRemove(domain)}
          >
            <X aria-hidden="true" />
          </Button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The owner's two settings: how long staff stay signed in without using the
 * app, and which email domains new invites may go to. Saved together.
 */
export function SecurityForm({ settings }: { settings: SecuritySettings }) {
  const queryClient = useQueryClient();
  const [hours, setHours] = useState<StaffIdleTimeoutHours>(settings.staffIdleTimeoutHours);
  const [domains, setDomains] = useState<string[]>(settings.allowedEmailDomains);
  const [typed, setTyped] = useState('');
  const [domainError, setDomainError] = useState<string>();
  const unchanged =
    hours === settings.staffIdleTimeoutHours &&
    domains.length === settings.allowedEmailDomains.length &&
    domains.every((domain, index) => domain === settings.allowedEmailDomains[index]);

  const save = useMutation({
    mutationFn: () =>
      updateSecuritySettings({ staffIdleTimeoutHours: hours, allowedEmailDomains: domains }),
    onSuccess: async () => {
      toast.success('Security settings saved');
      await queryClient.invalidateQueries({ queryKey: securityKeys.settings() });
    },
  });

  function addDomain() {
    const checked = checkDomain(typed, domains);
    if (!checked.ok) {
      setDomainError(checked.error);
      return;
    }
    setDomains([...domains, checked.domain]);
    setTyped('');
    setDomainError(undefined);
  }

  function handleDomainKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    // Enter adds the domain; it must not save the whole form half-typed.
    event.preventDefault();
    addDomain();
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (typed.trim()) {
      setDomainError('Add this domain to the list, or clear the field, before saving.');
      return;
    }
    save.mutate();
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      aria-label="Sessions and invites"
      className="bg-card shadow-raised grid gap-6 rounded-lg p-4 sm:p-6"
    >
      <Field
        label="Sign staff out after"
        hint="Staff are signed out after this long without using Admissions OS. Shorter is safer on shared office computers."
      >
        <Select<HoursValue>
          value={`${hours}`}
          onChange={(value) => setHours(hoursOf(value))}
          options={hoursOptions(settings.defaultStaffIdleTimeoutHours)}
        />
      </Field>
      <div className="grid gap-3">
        <Field
          label="Allowed email domains for invites"
          hint={`New invites can go only to addresses on these domains. Leave the list empty to allow any address. Up to ${String(MAX_ALLOWED_EMAIL_DOMAINS)} domains. People already in the team are not affected. ${FREE_PROVIDER_HINT}`}
          error={domainError}
        >
          <Input
            autoComplete="off"
            spellCheck={false}
            inputMode="url"
            placeholder="consultancy.com.np"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={handleDomainKey}
          />
        </Field>
        <div>
          <Button type="button" variant="secondary" size="sm" onClick={addDomain}>
            <Plus aria-hidden="true" />
            Add domain
          </Button>
        </div>
        <DomainList
          domains={domains}
          onRemove={(domain) => setDomains(domains.filter((d) => d !== domain))}
        />
      </div>
      {save.isError ? <FormMessage>{saveFailureText(save.error)}</FormMessage> : null}
      <div className="flex justify-end">
        <Button type="submit" pending={save.isPending} disabled={unchanged}>
          {save.isPending ? 'Saving' : 'Save'}
        </Button>
      </div>
    </form>
  );
}
