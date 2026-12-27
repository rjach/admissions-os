import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { AuthCard } from '@/components/auth-card';
import { CodeField, isCompleteCode } from '@/components/code-field';
import { Button, FormMessage, useLiveErrors } from '@aos/ui';
import { ApiError } from '@/lib/api-client';
import { verifyTwoFactorCode } from '@/lib/auth-actions';
import { pathAfterSignIn } from '@/lib/held-invite';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/two-factor')({
  head: () => pageHead('Enter your code'),
  component: TwoFactorScreen,
});

const LINK_CLASS = 'text-primary-ink font-medium underline underline-offset-4';

function TwoFactorFailure({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'conflict') {
    return (
      <FormMessage>
        Two-factor is not set up for this account yet.{' '}
        <Link to="/enrol-two-factor" className={LINK_CLASS}>
          Set it up now
        </Link>
      </FormMessage>
    );
  }
  if (error instanceof ApiError && error.code === 'unauthenticated') {
    // Also the answer when the password step has expired or the account is locked.
    return (
      <FormMessage>
        The code is wrong or has expired. Enter the newest code from your app. If it keeps failing,{' '}
        <Link to="/sign-in" className={LINK_CLASS}>
          sign in again
        </Link>
        .
      </FormMessage>
    );
  }
  if (error instanceof ApiError && error.code === 'rate_limited') {
    return (
      <FormMessage>Too many attempts from this device. Wait a minute, then try again.</FormMessage>
    );
  }
  return <FormMessage>Could not check the code. Check your connection and try again.</FormMessage>;
}

function TwoFactorScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useLiveErrors<string | undefined>(undefined, codeErrorNow, [
    code,
  ]);

  const verify = useMutation({
    mutationFn: () => verifyTwoFactorCode(code),
    onSuccess: async () => {
      // A new person is signed in: nothing cached before this moment is theirs.
      queryClient.clear();
      await navigate({ to: pathAfterSignIn() });
    },
    onError: () => setCode(''),
  });

  /** The check on what is on screen now. */
  function codeErrorNow(): string | undefined {
    if (!isCompleteCode(code)) return 'Enter the six digits shown in your authenticator app.';
    return undefined;
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = codeErrorNow();
    setCodeError(next);
    if (next) return;
    verify.mutate();
  }

  return (
    <AuthCard
      title="Enter your code"
      description="Open your authenticator app and enter the six-digit code for Admissions OS."
    >
      <form noValidate onSubmit={handleSubmit} className="grid gap-4">
        {verify.isError ? <TwoFactorFailure error={verify.error} /> : null}
        <CodeField value={code} onChange={setCode} error={codeError} autoFocus />
        <Button type="submit" className="w-full" pending={verify.isPending}>
          {verify.isPending ? 'Checking' : 'Continue'}
        </Button>
        <Link to="/sign-in" className="text-muted-foreground text-center text-sm underline">
          Back to sign in
        </Link>
      </form>
    </AuthCard>
  );
}
