import { PASSWORD_MIN_LENGTH, PersonNameSchema } from '@aos/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import { useLayoutEffect, useState, type SubmitEvent } from 'react';
import { AuthCard } from '@/components/auth-card';
import {
  FIELD_EXAMPLES,
  Button,
  EmptyState,
  Field,
  FormMessage,
  Input,
  useLiveErrors,
} from '@aos/ui';
import { NotFoundIllustration } from '@/illustrations';
import { ApiError } from '@/lib/api-client';
import { acceptInviteAsCurrentUser, acceptInviteAsNewUser } from '@/lib/auth-actions';
import { forgetHeldInviteToken, holdInviteToken, peekHeldInviteToken } from '@/lib/held-invite';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/accept-invite')({
  head: () => pageHead('Accept invite'),
  component: AcceptInviteScreen,
});

type InviteSource = 'link' | 'held';

/** The token travels in the fragment (`#token=...`), which the browser never sends to a server. */
function tokenFromFragment(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, '')).get('token');
}

function InvalidInvite() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4">
      <EmptyState
        illustration={NotFoundIllustration}
        title="This invite link does not work"
        description="It may have expired, been used already, or been replaced by a newer link. Ask the person who invited you to send a new one."
      />
    </main>
  );
}

function AcceptInviteScreen() {
  const router = useRouter();
  const hash = useLocation({ select: (location) => location.hash });
  // Read once, on the first render. The address bar is cleaned right after,
  // and later renders must not lose the token.
  const [invite] = useState<{ token: string; source: InviteSource } | null>(() => {
    const fromLink = tokenFromFragment(hash);
    if (fromLink) return { token: fromLink, source: 'link' };
    const held = peekHeldInviteToken();
    return held ? { token: held, source: 'held' } : null;
  });

  // Before the first paint, take the token out of the address bar so it is not
  // left in history, a screenshot or a shared screen.
  useLayoutEffect(() => {
    if (hash) router.history.replace(router.state.location.pathname);
  }, [hash, router]);

  if (!invite) return <InvalidInvite />;
  if (invite.source === 'held') return <AcceptAsCurrentUser token={invite.token} />;
  return <AcceptAsNewUser token={invite.token} />;
}

interface NewUserErrors {
  name?: string;
  password?: string;
  confirmation?: string;
}

function validateNewUser(name: string, password: string, confirmation: string): NewUserErrors {
  const errors: NewUserErrors = {};
  if (!PersonNameSchema.safeParse(name).success) errors.name = 'Enter your full name.';
  if (password.length < PASSWORD_MIN_LENGTH) {
    errors.password = `Use at least ${String(PASSWORD_MIN_LENGTH)} characters.`;
  }
  if (confirmation !== password) errors.confirmation = 'The two passwords do not match.';
  return errors;
}

function isBreachedPasswordError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.code === 'invalid_input' &&
    (error.issues ?? []).some((issue) => issue.path === 'body.password')
  );
}

function AcceptAsNewUser({ token }: { token: string }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [fieldErrors, setFieldErrors] = useLiveErrors<NewUserErrors>({}, errorsNow, [
    name,
    password,
    confirmation,
  ]);

  const accept = useMutation({
    mutationFn: () => acceptInviteAsNewUser({ token, name, password }),
    onSuccess: async ({ next }) => {
      if (next === 'enrol_two_factor') await navigate({ to: '/enrol-two-factor' });
    },
  });

  function signInToAccept() {
    holdInviteToken(token);
    void navigate({ to: '/sign-in' });
  }

  /** The form's checks on what is on screen now. */
  function errorsNow(): NewUserErrors {
    return validateNewUser(name, password, confirmation);
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = errorsNow();
    setFieldErrors(errors);
    if (errors.name || errors.password || errors.confirmation) return;
    accept.mutate();
  }

  if (accept.error instanceof ApiError && accept.error.code === 'not_found') {
    return <InvalidInvite />;
  }

  if (accept.data?.next === 'sign_in_to_accept') {
    return (
      <AuthCard
        title="You already have an account"
        description="Sign in with your existing password and two-factor code. You will then come back here to accept the invite."
      >
        <Button autoFocus onClick={signInToAccept} className="w-full">
          Sign in to accept this invite
        </Button>
      </AuthCard>
    );
  }

  const breached = isBreachedPasswordError(accept.error);
  const passwordError =
    fieldErrors.password ??
    (breached
      ? 'This password appears in a known data breach. Choose a different password.'
      : undefined);

  return (
    <AuthCard
      title="Accept your invite"
      description="Set up your account to join your consultancy's workspace."
    >
      <form noValidate onSubmit={handleSubmit} className="grid gap-4">
        {accept.isError && !breached ? (
          <FormMessage>
            {accept.error instanceof ApiError && accept.error.code === 'rate_limited'
              ? 'Too many attempts from this device. Wait a minute, then try again.'
              : 'Could not accept the invite. Check your connection and try again.'}
          </FormMessage>
        ) : null}
        <Field label="Full name" error={fieldErrors.name}>
          <Input
            placeholder={FIELD_EXAMPLES.personName}
            autoComplete="name"
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field
          label="Password"
          hint={`At least ${String(PASSWORD_MIN_LENGTH)} characters. A short sentence is easy to remember.`}
          error={passwordError}
        >
          <Input
            placeholder="A short sentence works well"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
        <Field label="Confirm password" error={fieldErrors.confirmation}>
          <Input
            placeholder="Type the same password again"
            type="password"
            autoComplete="new-password"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
          />
        </Field>
        <Button type="submit" className="w-full" pending={accept.isPending}>
          {accept.isPending ? 'Setting up your account' : 'Create account and join'}
        </Button>
        <div className="border-t pt-4 text-sm">
          <p className="text-muted-foreground">Already have an Admissions OS account?</p>
          <Button variant="link" className="px-0" onClick={signInToAccept}>
            Sign in to accept this invite
          </Button>
        </div>
      </form>
    </AuthCard>
  );
}

function AcceptAsCurrentUser({ token }: { token: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const accept = useMutation({
    mutationFn: () => acceptInviteAsCurrentUser(token),
    onSuccess: async () => {
      forgetHeldInviteToken();
      // The person now belongs to another organisation: the cached session is out of date.
      queryClient.clear();
      await navigate({ to: '/' });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'not_found') forgetHeldInviteToken();
    },
  });

  if (accept.error instanceof ApiError && accept.error.code === 'not_found') {
    return <InvalidInvite />;
  }

  const needsSignIn = accept.error instanceof ApiError && accept.error.code === 'unauthenticated';
  return (
    <AuthCard
      title="Accept your invite"
      description="You are signed in. Accept the invite to join this consultancy with your account."
    >
      <div className="grid gap-4">
        {needsSignIn ? (
          <FormMessage>Your sign-in has ended. Sign in again to accept this invite.</FormMessage>
        ) : null}
        {accept.isError && !needsSignIn ? (
          <FormMessage>
            Could not accept the invite. Check your connection and try again.
          </FormMessage>
        ) : null}
        {needsSignIn ? (
          <Button autoFocus onClick={() => void navigate({ to: '/sign-in' })}>
            Sign in to accept this invite
          </Button>
        ) : (
          <Button autoFocus onClick={() => accept.mutate()} pending={accept.isPending}>
            {accept.isPending ? 'Accepting' : 'Accept invite'}
          </Button>
        )}
      </div>
    </AuthCard>
  );
}
