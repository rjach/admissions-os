import { EmailSchema, PersonNameSchema } from '@aos/shared';
import {
  FIELD_EXAMPLES,
  Button,
  CopyOnce,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FormMessage,
  Input,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { RoleSelect, type AssignableRole } from '@/components/role-select';
import { ApiError } from '@/lib/api-client';
import { memberKeys } from '@/lib/members-api';
import { inviteMember } from '@/lib/members-actions';
import { BranchCheckboxes } from './branch-checkboxes';
import { failureSentence } from '@/lib/restricted-errors';

const DEFAULT_ROLE: AssignableRole = 'counsellor';

interface InviteErrors {
  name?: string;
  email?: string;
}

function validate(name: string, email: string): InviteErrors {
  const errors: InviteErrors = {};
  if (!PersonNameSchema.safeParse(name).success) errors.name = 'Enter their full name.';
  if (!EmailSchema.safeParse(email).success) errors.email = 'Enter a valid email address.';
  return errors;
}

function failureMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'This person is already an active member of your organisation.';
  }
  if (error instanceof ApiError && error.code === 'invalid_input') {
    return 'Check the name and email, then try again.';
  }
  return failureSentence(
    error,
    'Could not create the invite. Check your connection and try again.',
  );
}

/** The owner invites a person and receives a link to send them, shown once. */
export function InviteMemberDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AssignableRole>(DEFAULT_ROLE);
  const [branchIds, setBranchIds] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useLiveErrors<InviteErrors>({}, errorsNow, [
    name,
    email,
    role,
    branchIds,
  ]);

  const invite = useMutation({
    mutationFn: () => inviteMember({ name, email, role, branchIds }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: memberKeys.all() }),
  });

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && invite.isPending) return;
    onOpenChange(nextOpen);
    if (nextOpen) return;
    // Closing forgets the link: it is shown once, by design.
    invite.reset();
    setName('');
    setEmail('');
    setRole(DEFAULT_ROLE);
    setBranchIds([]);
    setFieldErrors({});
  }

  /** The form's checks on what is on screen now. */
  function errorsNow(): InviteErrors {
    return validate(name, email);
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = errorsNow();
    setFieldErrors(errors);
    if (errors.name || errors.email) return;
    invite.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        {invite.data ? (
          <div className="grid gap-5">
            <DialogHeader>
              <DialogTitle>Send {name} their invite</DialogTitle>
              <DialogDescription>
                {invite.data.inviteUrl
                  ? 'Send the link yourself. Inviting them again replaces the old link.'
                  : invite.data.emailStatus === 'queued'
                    ? 'Their invitation is queued for email delivery. If it does not arrive, invite them again.'
                    : invite.data.emailStatus === 'accepted'
                      ? 'The invitation email was accepted for delivery. If it does not arrive, invite them again.'
                      : 'Email delivery could not be confirmed. Invite them again to send a new link.'}
              </DialogDescription>
            </DialogHeader>
            {invite.data.inviteUrl ? (
              <CopyOnce label="Invite link" recipient={email} value={invite.data.inviteUrl} />
            ) : null}
            <DialogFooter>
              <Button variant="secondary" onClick={() => handleOpenChange(false)}>
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form noValidate onSubmit={handleSubmit} className="grid gap-5">
            <DialogHeader>
              <DialogTitle>Invite a member</DialogTitle>
              <DialogDescription>
                They set their own password and two-factor from the invitation.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4">
              <Field label="Full name" error={fieldErrors.name}>
                <Input
                  placeholder={FIELD_EXAMPLES.personName}
                  autoComplete="off"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>
              <Field label="Email" error={fieldErrors.email}>
                <Input
                  placeholder={FIELD_EXAMPLES.email}
                  type="email"
                  autoComplete="off"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </Field>
              <RoleSelect value={role} onChange={setRole} />
              <BranchCheckboxes value={branchIds} onChange={setBranchIds} />
            </div>
            {invite.isError ? <FormMessage>{failureMessage(invite.error)}</FormMessage> : null}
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
