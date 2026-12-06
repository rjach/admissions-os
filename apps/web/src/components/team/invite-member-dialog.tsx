import { EmailSchema, PersonNameSchema } from '@aos/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import { useState, type SubmitEvent } from 'react';
import { CopyButton } from '@/components/copy-button';
import { RoleSelect, type AssignableRole } from '@/components/role-select';
import { FormMessage, TextField } from '@/components/text-field';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { ApiError } from '@/lib/api-client';
import { inviteMember, memberKeys } from '@/lib/members-api';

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
  return 'Could not create the invite. Check your connection and try again.';
}

/** The owner invites a person and receives a link to send them, shown once. */
export function InviteMemberDialog() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AssignableRole>(DEFAULT_ROLE);
  const [fieldErrors, setFieldErrors] = useState<InviteErrors>({});

  const invite = useMutation({
    // No branch picker yet: branches have no screen, so invites start with none.
    mutationFn: () => inviteMember({ name, email, role, branchIds: [] }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: memberKeys.all() }),
  });

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) return;
    // Closing forgets the link: it is shown once, by design.
    invite.reset();
    setName('');
    setEmail('');
    setRole(DEFAULT_ROLE);
    setFieldErrors({});
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = validate(name, email);
    setFieldErrors(errors);
    if (errors.name || errors.email) return;
    invite.mutate();
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>
          <UserPlus aria-hidden="true" />
          Invite a member
        </Button>
      </DialogTrigger>
      <DialogContent>
        {invite.data ? (
          <>
            <DialogHeader>
              <DialogTitle>Send this invite link</DialogTitle>
              <DialogDescription>
                This link is shown only once. Copy it now and send it to {name} yourself, for
                example by email or WhatsApp. If it is lost, invite them again: the old link then
                stops working.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="invite-link">Invite link</Label>
              <input
                id="invite-link"
                readOnly
                value={invite.data.inviteUrl}
                onFocus={(event) => event.target.select()}
                className="border-input bg-muted h-11 w-full rounded-md border px-3 font-mono text-sm"
              />
            </div>
            <CopyButton value={invite.data.inviteUrl} label="Copy invite link" />
            <DialogFooter>
              <Button variant="outline" onClick={() => handleOpenChange(false)}>
                Done
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form noValidate onSubmit={handleSubmit} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Invite a member</DialogTitle>
              <DialogDescription>
                You will get a link to send them. They set their own password and two-factor.
              </DialogDescription>
            </DialogHeader>
            {invite.isError ? <FormMessage>{failureMessage(invite.error)}</FormMessage> : null}
            <TextField
              id="invite-name"
              label="Full name"
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
              error={fieldErrors.name}
            />
            <TextField
              id="invite-email"
              label="Email"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              error={fieldErrors.email}
            />
            <RoleSelect id="invite-role" value={role} onChange={setRole} />
            <DialogFooter>
              <Button type="submit" disabled={invite.isPending}>
                {invite.isPending ? 'Creating invite' : 'Create invite link'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
