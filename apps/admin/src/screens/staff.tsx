import {
  FIELD_EXAMPLES,
  Avatar,
  Badge,
  Button,
  CheckboxGroup,
  ConfirmDialog,
  CopyOnce,
  Crumb,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  Input,
  ListLoading,
  Page,
  PageHeader,
  toast,
  type ChoiceOption,
} from '@aos/ui';
import { PLATFORM_ROLES, type PlatformRole, type StaffMember } from '@aos/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal, ShieldCheck, UserMinus, UserPlus } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { FormError, issueFor } from '@/components/form-error';
import { LoadMore } from '@/components/load-more';
import { ReasonField, reasonError } from '@/components/reason-field';
import { ErrorState, NoRecordsState } from '@/components/states';
import { adminChanges, adminKeys, staffQuery } from '@/lib/admin-api';
import { useAdminSession } from '@/lib/admin-session';
import { formatDate, label } from '@/lib/format';

/** What each role can do, from the permission matrix in @aos/shared/admin-permissions. */
const ROLE_DESCRIPTIONS: Record<PlatformRole, string> = {
  platform_owner: 'Everything, including admin users, custom prices and the admin audit log.',
  support: 'Tenants and feature flags, including AI kill switches.',
  finance: 'Tenants, plan changes and pilot extensions.',
  pack_editor: 'Country packs when that screen exists. No tenant access.',
};

const ROLE_OPTIONS: ChoiceOption<PlatformRole>[] = PLATFORM_ROLES.map((role) => ({
  value: role,
  label: label(role),
  description: ROLE_DESCRIPTIONS[role],
}));

function InviteDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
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

  function handleOpenChange(next: boolean) {
    if (invite.isPending) return;
    onOpenChange(next);
    if (next) return;
    // Closing forgets the link: it is shown once, by design.
    invite.reset();
    setEmail('');
    setName('');
    setRoles([]);
    setReason('');
    setChecked(false);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (!email.includes('@') || !name.trim() || roles.length === 0 || reasonError(reason)) return;
    invite.mutate({ email, name, roles, reason });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {invite.isSuccess ? (
          <>
            <DialogHeader>
              <DialogTitle>Send {name} their invite</DialogTitle>
              <DialogDescription>
                {invite.data.inviteUrl
                  ? 'Send the link to them. They set their own password and two-factor.'
                  : invite.data.emailStatus === 'queued'
                    ? 'Their invitation is queued for email delivery. If it does not arrive, invite them again.'
                    : invite.data.emailStatus === 'accepted'
                      ? 'Their invitation email was accepted for delivery.'
                      : 'Email delivery could not be confirmed. Invite them again to send a new link.'}
              </DialogDescription>
            </DialogHeader>
            {invite.data.inviteUrl ? (
              <CopyOnce label="Admin invite link" recipient={email} value={invite.data.inviteUrl} />
            ) : null}
            <DialogFooter>
              <Button variant="secondary" onClick={() => handleOpenChange(false)}>
                Done
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form noValidate onSubmit={submit} className="grid gap-5">
            <DialogHeader>
              <DialogTitle>Invite an admin</DialogTitle>
              <DialogDescription>
                Our own staff only. Give the fewest roles that let them do the job.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" error={checked && !name.trim() ? 'Enter their name' : undefined}>
                <Input
                  placeholder={FIELD_EXAMPLES.personName}
                  autoComplete="off"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>
              <Field
                label="Email"
                error={
                  checked && !email.includes('@')
                    ? 'Enter their email'
                    : issueFor(invite.error, 'body.email')
                }
              >
                <Input
                  placeholder={FIELD_EXAMPLES.email}
                  type="email"
                  autoComplete="off"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </Field>
            </div>
            <CheckboxGroup
              legend="Roles"
              options={ROLE_OPTIONS}
              value={roles}
              onChange={setRoles}
              error={checked && roles.length === 0 ? 'Choose at least one role' : undefined}
            />
            <ReasonField
              value={reason}
              onChange={setReason}
              error={checked ? reasonError(reason) : undefined}
              placeholder="For example: new support hire, starts Monday"
            />
            <FormError error={invite.error} />
            <DialogFooter>
              <Button variant="secondary" onClick={() => handleOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" pending={invite.isPending}>
                {invite.isPending ? 'Creating invite' : 'Create invite link'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ChangeRolesDialog({ member, onClose }: { member: StaffMember; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [roles, setRoles] = useState<PlatformRole[]>(member.roles);
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const change = useMutation({
    mutationFn: () => adminChanges.changeStaffRoles(member.id, { roles, reason }),
    onSuccess: async () => {
      toast.success(`Roles changed for ${member.name}`, {
        description: 'They are signed out everywhere and sign in again with the new roles.',
      });
      await queryClient.invalidateQueries({ queryKey: adminKeys.allStaff });
      onClose();
    },
  });
  const unchanged = [...roles].sort().join() === [...member.roles].sort().join();

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if (roles.length === 0 || reasonError(reason)) return;
    change.mutate();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !change.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Roles for {member.name}</DialogTitle>
            <DialogDescription>
              Saving signs them out on every device. They sign in again with the new roles.
            </DialogDescription>
          </DialogHeader>
          <CheckboxGroup
            legend="Roles"
            options={ROLE_OPTIONS}
            value={roles}
            onChange={setRoles}
            error={checked && roles.length === 0 ? 'Choose at least one role' : undefined}
          />
          <ReasonField
            value={reason}
            onChange={setReason}
            error={checked ? reasonError(reason) : undefined}
          />
          <FormError error={change.error} />
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={change.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={change.isPending} disabled={unchanged}>
              {change.isPending ? 'Saving roles' : 'Save roles'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeactivateDialog({ member, onClose }: { member: StaffMember; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const deactivate = useMutation({
    mutationFn: () => adminChanges.deactivateStaff(member.id, { reason }),
    onSuccess: async () => {
      toast.success(`${member.name} deactivated`, { description: 'Their sessions have ended.' });
      await queryClient.invalidateQueries({ queryKey: adminKeys.allStaff });
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      icon={<UserMinus />}
      tone="destructive"
      title={`Deactivate ${member.name}?`}
      description="They are signed out everywhere at once and cannot sign in again. This cannot be undone here; invite them again if needed."
      confirmLabel="Deactivate and sign out"
      pendingLabel="Deactivating"
      pending={deactivate.isPending}
      onConfirm={() => {
        setChecked(true);
        if (!reasonError(reason)) deactivate.mutate();
      }}
    >
      <div className="grid gap-3">
        <ReasonField
          value={reason}
          onChange={setReason}
          error={checked ? reasonError(reason) : undefined}
          placeholder="For example: left the company"
        />
        <FormError error={deactivate.error} />
      </div>
    </ConfirmDialog>
  );
}

type Managing = { member: StaffMember; task: 'roles' | 'deactivate' } | null;

/** Our own staff: roles, two-factor state, invites, deactivation. */
export function StaffScreen({ startInvite = false }: { startInvite?: boolean }) {
  const session = useAdminSession();
  const staff = useInfiniteQuery(staffQuery);
  const [inviting, setInviting] = useState(startInvite);
  const [managing, setManaging] = useState<Managing>(null);
  const items = staff.data?.pages.flatMap((page) => page.items) ?? [];
  const inviteButton = (
    <Button onClick={() => setInviting(true)}>
      <UserPlus aria-hidden="true" />
      Invite admin
    </Button>
  );

  return (
    <Page crumbs={<Crumb current>Admin users</Crumb>}>
      <PageHeader
        title="Admin users"
        description="Our own staff with access to this portal. Review access every quarter, and remove it the day someone leaves."
        actions={inviteButton}
      />
      {staff.isPending ? (
        <ListLoading label="Loading admin users" />
      ) : staff.isError ? (
        <ErrorState error={staff.error} onRetry={() => void staff.refetch()} />
      ) : items.length === 0 ? (
        <NoRecordsState
          title="No admin users"
          description="Invite our staff to give them access."
          action={inviteButton}
        />
      ) : (
        <ul className="bg-card shadow-raised divide-y rounded-lg">
          {items.map((member) => {
            const isSelf = member.id === session.staff.id;
            const manageable = member.status !== 'deactivated' && !isSelf;
            return (
              <li key={member.id} className="flex items-center gap-3 px-4 py-3">
                <Avatar name={member.name} size="lg" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 truncate text-sm font-medium">
                    {member.name}
                    {isSelf ? (
                      <span className="text-faint-foreground text-xs font-normal">You</span>
                    ) : null}
                  </p>
                  <p className="text-muted-foreground truncate text-[13px]">
                    {member.email} · since {formatDate(member.createdAt)}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {member.roles.map((role) => (
                      <Badge key={role} tone="primary">
                        {label(role)}
                      </Badge>
                    ))}
                    {member.status !== 'active' ? (
                      <Badge tone={member.status === 'invited' ? 'warning' : 'neutral'} dot>
                        {label(member.status)}
                      </Badge>
                    ) : null}
                    {member.status !== 'deactivated' && !member.twoFactorEnabled ? (
                      <Badge tone="warning">Two-factor not set up</Badge>
                    ) : null}
                  </div>
                </div>
                {member.twoFactorEnabled ? (
                  <ShieldCheck
                    role="img"
                    aria-label="Two-factor on"
                    className="text-success hidden size-4 shrink-0 sm:block"
                  />
                ) : null}
                {manageable ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="quiet" size="icon-sm" aria-label={`Manage ${member.name}`}>
                        <MoreHorizontal aria-hidden="true" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setManaging({ member, task: 'roles' })}>
                        <ShieldCheck aria-hidden="true" />
                        Change roles
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        tone="destructive"
                        onSelect={() => setManaging({ member, task: 'deactivate' })}
                      >
                        <UserMinus aria-hidden="true" />
                        Deactivate
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <span className="size-(--control-h-sm) shrink-0" />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <LoadMore
        hasMore={staff.hasNextPage}
        loading={staff.isFetchingNextPage}
        onLoad={() => void staff.fetchNextPage()}
      />
      <InviteDialog open={inviting} onOpenChange={setInviting} />
      {managing?.task === 'roles' ? (
        <ChangeRolesDialog member={managing.member} onClose={() => setManaging(null)} />
      ) : null}
      {managing?.task === 'deactivate' ? (
        <DeactivateDialog member={managing.member} onClose={() => setManaging(null)} />
      ) : null}
    </Page>
  );
}
