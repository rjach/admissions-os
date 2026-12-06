import { PLATFORM_ROLES, type PlatformRole, type StaffMember } from '@aos/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { CopyOnce } from '@/components/copy-once';
import { Field } from '@/components/field';
import { FormError, issueFor } from '@/components/form-error';
import { LoadMore } from '@/components/load-more';
import { PageHeader, Section } from '@/components/page';
import { ReasonField, reasonError } from '@/components/reason-field';
import { ErrorState, NoRecordsState } from '@/components/states';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ListSkeleton } from '@/components/ui/skeleton';
import { adminChanges, adminKeys, staffQuery } from '@/lib/admin-api';
import { formatDate, label } from '@/lib/format';

function RoleChoice({
  roles,
  onChange,
  error,
  legend,
}: {
  roles: PlatformRole[];
  onChange: (roles: PlatformRole[]) => void;
  error?: string | undefined;
  legend: string;
}) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{legend}</legend>
      {PLATFORM_ROLES.map((role) => (
        <label key={role} className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={roles.includes(role)}
            onChange={(event) => {
              onChange(
                event.target.checked ? [...roles, role] : roles.filter((each) => each !== role),
              );
            }}
          />
          {label(role)}
        </label>
      ))}
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

function InviteForm() {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [roles, setRoles] = useState<PlatformRole[]>([]);
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const invite = useMutation({
    mutationFn: adminChanges.inviteStaff,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: adminKeys.allStaff }),
  });

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (!email.includes('@') || !name.trim() || roles.length === 0 || reasonError(reason)) return;
    invite.mutate({ email, name, roles, reason });
  }

  return (
    <Section title="Invite an admin">
      {invite.isSuccess ? (
        <CopyOnce label={`Admin invite for ${email}`} value={invite.data.inviteUrl} />
      ) : (
        <form noValidate onSubmit={submit} className="space-y-3">
          <Field
            label="Email"
            error={
              checked && !email.includes('@')
                ? 'Enter their email'
                : issueFor(invite.error, 'body.email')
            }
          >
            <Input
              type="email"
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
              }}
            />
          </Field>
          <Field label="Name" error={checked && !name.trim() ? 'Enter their name' : undefined}>
            <Input
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </Field>
          <RoleChoice
            legend="Roles"
            roles={roles}
            onChange={setRoles}
            error={checked && roles.length === 0 ? 'Choose at least one role' : undefined}
          />
          <ReasonField
            value={reason}
            onChange={setReason}
            error={checked ? reasonError(reason) : undefined}
          />
          <FormError error={invite.error} />
          <Button type="submit" disabled={invite.isPending}>
            {invite.isPending ? 'Inviting' : 'Invite'}
          </Button>
        </form>
      )}
    </Section>
  );
}

/** Change roles or deactivate one admin. Both end the person's sessions. */
function ManageStaff({ member, onDone }: { member: StaffMember; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [roles, setRoles] = useState<PlatformRole[]>(member.roles);
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: adminKeys.allStaff });
    onDone();
  };
  const changeRoles = useMutation({
    mutationFn: () => adminChanges.changeStaffRoles(member.id, { roles, reason }),
    onSuccess: done,
  });
  const deactivate = useMutation({
    mutationFn: () => adminChanges.deactivateStaff(member.id, { reason }),
    onSuccess: done,
  });

  function guarded(action: () => void) {
    setChecked(true);
    if (!reasonError(reason)) action();
  }

  return (
    <div className="bg-muted mt-2 space-y-3 rounded-md p-3">
      <RoleChoice legend={`Roles for ${member.name}`} roles={roles} onChange={setRoles} />
      <ReasonField
        value={reason}
        onChange={setReason}
        error={checked ? reasonError(reason) : undefined}
      />
      <FormError error={changeRoles.error ?? deactivate.error} />
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={roles.length === 0 || changeRoles.isPending}
          onClick={() => {
            guarded(() => {
              changeRoles.mutate();
            });
          }}
        >
          Save roles
        </Button>
        {confirmDeactivate ? (
          <Button
            variant="destructive"
            disabled={deactivate.isPending}
            onClick={() => {
              guarded(() => {
                deactivate.mutate();
              });
            }}
          >
            Deactivate and sign out everywhere
          </Button>
        ) : (
          <Button
            variant="outline"
            onClick={() => {
              setConfirmDeactivate(true);
            }}
          >
            Deactivate
          </Button>
        )}
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** Our own staff: roles, two-factor state, invites, deactivation. */
export function StaffScreen() {
  const staff = useInfiniteQuery(staffQuery);
  const [managing, setManaging] = useState<string | null>(null);
  const items = staff.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <>
      <PageHeader
        title="Admin users"
        description="Review access every quarter. Remove it the day someone leaves."
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div>
          {staff.isPending ? (
            <ListSkeleton label="Loading admin users" />
          ) : staff.isError ? (
            <ErrorState error={staff.error} onRetry={() => void staff.refetch()} />
          ) : items.length === 0 ? (
            <NoRecordsState title="No admin users" description="Invite our staff from the form." />
          ) : (
            <ul className="divide-y rounded-lg border">
              {items.map((member) => (
                <li key={member.id} className="p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium">{member.name}</p>
                      <p className="text-muted-foreground text-sm">
                        {member.email} · since {formatDate(member.createdAt)}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {member.roles.map((role) => (
                          <Badge key={role}>{label(role)}</Badge>
                        ))}
                        <Badge tone={member.status === 'active' ? 'strong' : 'neutral'}>
                          {label(member.status)}
                        </Badge>
                        <Badge tone={member.twoFactorEnabled ? 'neutral' : 'warning'}>
                          {member.twoFactorEnabled ? 'Two-factor on' : 'Two-factor not set up'}
                        </Badge>
                      </div>
                    </div>
                    {member.status !== 'deactivated' && managing !== member.id ? (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setManaging(member.id);
                        }}
                      >
                        Manage
                      </Button>
                    ) : null}
                  </div>
                  {managing === member.id ? (
                    <ManageStaff
                      member={member}
                      onDone={() => {
                        setManaging(null);
                      }}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          <LoadMore
            hasMore={staff.hasNextPage}
            loading={staff.isFetchingNextPage}
            onLoad={() => void staff.fetchNextPage()}
          />
        </div>
        <InviteForm />
      </div>
    </>
  );
}
