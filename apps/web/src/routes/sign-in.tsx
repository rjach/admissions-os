import { EmailSchema } from '@aos/shared';
import { useMutation } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { AuthCard } from '@/components/auth-card';
import { FIELD_EXAMPLES, Button, Field, FormMessage, Input, useLiveErrors } from '@aos/ui';
import { ApiError } from '@/lib/api-client';
import { signInWithPassword } from '@/lib/auth-actions';
import { hasHeldInviteToken } from '@/lib/held-invite';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/sign-in')({
  head: () => pageHead('Sign in'),
  component: SignInScreen,
});

interface FieldErrors {
  email?: string;
  password?: string;
}

function validate(email: string, password: string): FieldErrors {
  const errors: FieldErrors = {};
  if (!EmailSchema.safeParse(email).success) errors.email = 'Enter your email address.';
  if (password.length === 0) errors.password = 'Enter your password.';
  return errors;
}

// The API gives one answer for an unknown email, a wrong password and a locked
// account, so that nobody can learn which accounts exist. The text says so too.
function failureMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'unauthenticated') {
    return 'The email or password is wrong. After several wrong attempts the account is locked for a while, so wait before trying again.';
  }
  if (error instanceof ApiError && error.code === 'rate_limited') {
    return 'Too many attempts from this device. Wait a minute, then try again.';
  }
  return 'Could not sign in. Check your connection and try again.';
}

function SignInScreen() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useLiveErrors<FieldErrors>({}, errorsNow, [
    email,
    password,
  ]);

  const signIn = useMutation({
    mutationFn: () => signInWithPassword({ email, password }),
    onSuccess: ({ next }) =>
      navigate({ to: next === 'two_factor' ? '/two-factor' : '/enrol-two-factor' }),
    onError: () => setPassword(''),
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): FieldErrors {
    return validate(email, password);
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = errorsNow();
    setFieldErrors(errors);
    if (errors.email || errors.password) return;
    signIn.mutate();
  }

  return (
    <AuthCard
      title="Sign in"
      description={
        hasHeldInviteToken()
          ? 'Sign in to accept your invite. You will be asked for your two-factor code as usual.'
          : "Sign in to your consultancy's workspace."
      }
    >
      <form noValidate onSubmit={handleSubmit} className="grid gap-4">
        {signIn.isError ? <FormMessage>{failureMessage(signIn.error)}</FormMessage> : null}
        <Field label="Email" error={fieldErrors.email}>
          <Input
            placeholder={FIELD_EXAMPLES.email}
            type="email"
            autoComplete="username"
            autoFocus
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </Field>
        <Field label="Password" error={fieldErrors.password}>
          <Input
            placeholder="Your password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
        <Button type="submit" className="w-full" pending={signIn.isPending}>
          {signIn.isPending ? 'Signing in' : 'Sign in'}
        </Button>
      </form>
    </AuthCard>
  );
}
