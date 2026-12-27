import { can, type Role, type Student, type StudentPortalStatus } from '@aos/shared';
import {
  Badge,
  Button,
  ConfirmDialog,
  CopyOnce,
  DescriptionList,
  FormMessage,
  Section,
  toast,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MailPlus, PencilLine, UserX } from 'lucide-react';
import { useState } from 'react';
import { PortalSignInLink } from '@/components/portal/portal-sign-in-link';
import { EditProfileDialog } from '@/components/students/edit-profile-dialog';
import { ApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/format';
import { portalKeys } from '@/lib/portal-api';
import { disablePortalAccess, inviteToPortal } from '@/lib/portal-actions';
import { studentKeys } from '@/lib/students-api';
import { failureSentence } from '@/lib/restricted-errors';

type Account = NonNullable<StudentPortalStatus['account']>;
type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

const SEND_IT_YOURSELF =
  'Send it to the student yourself, by a channel you trust. Opening it sends a six-digit code to the student’s email.';

function accountState(account: Account | null, now: Date): { label: string; tone: BadgeTone } {
  if (!account) return { label: 'Not invited', tone: 'neutral' };
  if (account.status === 'active') return { label: 'Active', tone: 'success' };
  if (account.status === 'disabled') return { label: 'Disabled', tone: 'neutral' };
  const expired = account.inviteExpiresAt !== null && new Date(account.inviteExpiresAt) <= now;
  return expired
    ? { label: 'Invite expired', tone: 'warning' }
    : { label: 'Invited', tone: 'primary' };
}

function accountFacts(account: Account | null, now: Date) {
  const state = accountState(account, now);
  const facts = [
    {
      label: 'Portal access',
      value: (
        <Badge tone={state.tone} dot>
          {state.label}
        </Badge>
      ),
    },
  ];
  if (account?.status === 'invited' && account.inviteExpiresAt) {
    facts.push({
      label: state.label === 'Invite expired' ? 'Link stopped working' : 'Link works until',
      value: <span className="tabular">{formatDateTime(account.inviteExpiresAt)}</span>,
    });
  }
  if (account && account.status !== 'invited') {
    facts.push({
      label: 'Last signed in',
      value: account.lastSignInAt ? (
        <span className="tabular">{formatDateTime(account.lastSignInAt)}</span>
      ) : (
        <span className="text-muted-foreground font-normal">Not signed in yet</span>
      ),
    });
  }
  return facts;
}

function inviteFailure(error: unknown): string {
  if (error instanceof ApiError && error.code === 'unavailable') {
    return 'The student portal is not switched on for your organisation yet. Ask support.';
  }
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'Could not send the invite. Another student’s portal account may use this email, the student may already use the portal, or the invite was sent again too often today. Check the email, or try again tomorrow.';
  }
  return failureSentence(error, 'Could not create the invite. Try again.');
}

function inviteLabel(account: Account | null): string {
  if (!account) return 'Invite to the portal';
  return account.status === 'disabled' ? 'Invite again' : 'Send the invite again';
}

/**
 * The student's portal account: whether they are invited or signing in, the
 * invite link (shown once, for staff to pass on), the sign-in link (any
 * time), and disabling access.
 */
export function PortalAccess({
  student,
  account,
  signInUrl,
  role,
  now,
}: {
  student: Student;
  account: Account | null;
  /** Null when there is no account or the portal is not configured. */
  signInUrl: string | null;
  role: Role;
  /** Passed in so the expiry reads the same in tests. */
  now: Date;
}) {
  const queryClient = useQueryClient();
  const [confirmingDisable, setConfirmingDisable] = useState(false);
  const [editing, setEditing] = useState(false);
  const refresh = () =>
    Promise.all(
      [portalKeys.status(student.id), studentKeys.timeline(student.id)].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
  const invite = useMutation({
    mutationFn: () => inviteToPortal(student.id),
    onSuccess: async () => {
      toast.success('Invite link created');
      await refresh();
    },
  });
  const disable = useMutation({
    mutationFn: () => disablePortalAccess(student.id),
    onSuccess: async () => {
      toast.success('Portal access disabled');
      invite.reset();
      setConfirmingDisable(false);
      await refresh();
    },
  });

  const canManage = can(role, 'portal.invite');
  const canInvite = canManage && account?.status !== 'active';
  const canDisable = canManage && (account?.status === 'invited' || account?.status === 'active');
  const hasEmail = student.email !== null;
  const canSignIn = account?.status === 'invited' || account?.status === 'active';

  return (
    <Section
      title="Portal access"
      description="The student signs in to the portal with a code sent to their email. They see their checklist, agreement, payments and messages there."
    >
      <DescriptionList items={accountFacts(account, now)} />
      {invite.data ? (
        <div className="grid gap-2 border-t p-4">
          {invite.data.inviteUrl ? (
            <CopyOnce label="Portal invite link" value={invite.data.inviteUrl} />
          ) : null}
          <p className="text-muted-foreground text-[13px] leading-snug">
            {invite.data.inviteUrl
              ? `The link works once, until ${formatDateTime(invite.data.expiresAt)}. ${SEND_IT_YOURSELF}`
              : invite.data.emailStatus === 'queued'
                ? 'The portal invitation is queued for email delivery. If it does not arrive, send a new invitation.'
                : invite.data.emailStatus === 'accepted'
                  ? 'The portal invitation email was accepted for delivery. If it does not arrive, send a new invitation.'
                  : 'Email delivery could not be confirmed. Send a new invitation to try again.'}
          </p>
        </div>
      ) : null}
      {canSignIn && signInUrl ? <PortalSignInLink url={signInUrl} /> : null}
      {canInvite && !hasEmail ? (
        <div className="grid gap-3 border-t p-4">
          <p className="text-[13px] leading-snug">
            Add the student’s email before inviting them. Sign-in codes go only to that email.
          </p>
          {can(role, 'student.update') ? (
            <Button
              variant="secondary"
              size="sm"
              className="justify-self-start"
              onClick={() => setEditing(true)}
            >
              <PencilLine aria-hidden="true" />
              Add an email
            </Button>
          ) : (
            <p className="text-muted-foreground text-[13px]">
              Ask a colleague who can edit the profile to add it.
            </p>
          )}
        </div>
      ) : null}
      {(canInvite && hasEmail) || canDisable ? (
        <div className="grid gap-3 border-t p-4">
          {invite.isError ? <FormMessage>{inviteFailure(invite.error)}</FormMessage> : null}
          <div className="flex flex-wrap gap-2">
            {canInvite && hasEmail ? (
              <Button
                size="sm"
                variant={account ? 'secondary' : 'default'}
                pending={invite.isPending}
                onClick={() => invite.mutate()}
              >
                <MailPlus aria-hidden="true" />
                {invite.isPending ? 'Creating the link' : inviteLabel(account)}
              </Button>
            ) : null}
            {canDisable ? (
              <Button variant="secondary" size="sm" onClick={() => setConfirmingDisable(true)}>
                <UserX aria-hidden="true" />
                Disable access
              </Button>
            ) : null}
          </div>
          {canInvite && hasEmail && account?.status === 'invited' ? (
            <p className="text-muted-foreground text-xs">
              Sending the invite again makes the earlier link stop working.
            </p>
          ) : null}
        </div>
      ) : null}
      <ConfirmDialog
        open={confirmingDisable}
        onOpenChange={setConfirmingDisable}
        title="Disable portal access?"
        description={`${student.fullName} will not be able to sign in to the portal, and any portal session they have open ends now. Their records stay as they are. You can invite them again later.`}
        confirmLabel="Disable access"
        pendingLabel="Disabling"
        tone="destructive"
        pending={disable.isPending}
        onConfirm={() => disable.mutate()}
        icon={<UserX />}
      >
        {disable.isError ? (
          <FormMessage>
            {failureSentence(disable.error, 'Could not disable access. Try again.')}
          </FormMessage>
        ) : null}
      </ConfirmDialog>
      {editing ? (
        <EditProfileDialog student={student} role={role} onClose={() => setEditing(false)} />
      ) : null}
    </Section>
  );
}
