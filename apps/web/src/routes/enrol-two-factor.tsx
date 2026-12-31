import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { AuthCard } from '@/components/auth-card';
import { CodeField, isCompleteCode } from '@/components/code-field';
import { CopyButton } from '@/components/copy-button';
import { Button, FormMessage, QrCode, useLiveErrors } from '@aos/ui';
import { ApiError } from '@/lib/api-client';
import { confirmTwoFactorEnrolment, startTwoFactorEnrolment } from '@/lib/auth-actions';
import { pathAfterSignIn } from '@/lib/held-invite';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/enrol-two-factor')({
  head: () => pageHead('Set up two-factor'),
  component: EnrolTwoFactorScreen,
});

const LINK_CLASS = 'text-primary-ink font-medium underline underline-offset-4';
const KEY_GROUP_SIZE = 4;

/** Splits the key into groups of four, which is how people read and type it. */
function groupSetupKey(secret: string): string[] {
  return secret.match(new RegExp(`.{1,${KEY_GROUP_SIZE}}`, 'g')) ?? [];
}

function StartFailure({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'conflict') {
    return (
      <FormMessage>
        Two-factor is already set up for this account.{' '}
        <Link to="/two-factor" className={LINK_CLASS}>
          Enter your code
        </Link>
      </FormMessage>
    );
  }
  if (error instanceof ApiError && error.code === 'unauthenticated') {
    return (
      <FormMessage>
        Your sign-in has expired.{' '}
        <Link to="/sign-in" className={LINK_CLASS}>
          Sign in again
        </Link>
      </FormMessage>
    );
  }
  return <FormMessage>Could not start the setup. Check your connection and try again.</FormMessage>;
}

function ConfirmFailure({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'unauthenticated') {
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

function EnrolTwoFactorScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useLiveErrors<string | undefined>(undefined, codeErrorNow, [
    code,
  ]);

  // Starting is a button, not automatic: each start replaces the secret, so
  // it must happen once, when the person is ready to scan it.
  const start = useMutation({ mutationFn: startTwoFactorEnrolment });
  const confirm = useMutation({
    mutationFn: () => confirmTwoFactorEnrolment(code),
    onSuccess: async () => {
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

  function handleConfirm(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = codeErrorNow();
    setCodeError(next);
    if (next) return;
    confirm.mutate();
  }

  if (!start.data) {
    return (
      <AuthCard
        title="Set up two-factor"
        description="Every sign-in needs a code from an authenticator app on your phone, such as Google Authenticator or Microsoft Authenticator. Install one, then continue."
      >
        <div className="grid gap-4">
          {start.isError ? <StartFailure error={start.error} /> : null}
          <Button autoFocus onClick={() => start.mutate()} pending={start.isPending}>
            {start.isPending ? 'Preparing your key' : 'Show my setup key'}
          </Button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Set up two-factor"
      description="Add Admissions OS to your authenticator app, then enter the code it shows."
    >
      <div className="grid gap-6">
        <section aria-labelledby="setup-key-heading" className="grid gap-3">
          <h2 id="setup-key-heading" className="text-sm font-medium">
            1. Add the account to your app
          </h2>
          <p className="text-muted-foreground text-sm">
            In your authenticator app, choose to scan a QR code and point your phone at this one. It
            is shown only now.
          </p>
          <QrCode
            value={start.data.otpauthUri}
            label="QR code that adds Admissions OS to your authenticator app"
            className="mx-auto"
          />
          <p className="text-muted-foreground text-sm">
            If your app is on this device, open the link. If you cannot scan, type the setup key
            into your app.
          </p>
          <Button asChild variant="secondary">
            <a href={start.data.otpauthUri}>Open in authenticator app</a>
          </Button>
          <p className="text-sm font-medium" id="setup-key-label">
            Setup key
          </p>
          {/* Each group is kept whole on one line, so a group is never split while typing. */}
          <p
            aria-labelledby="setup-key-label"
            className="bg-muted flex flex-wrap gap-x-3 gap-y-1 rounded-md p-3 font-mono text-base"
          >
            {groupSetupKey(start.data.secret).map((group, index) => (
              <span key={index}>
                {group}
                {/* A space between groups, so copying the text by hand keeps them apart. */}{' '}
              </span>
            ))}
          </p>
          <CopyButton value={start.data.secret} label="Copy setup key" />
        </section>
        <form noValidate onSubmit={handleConfirm} className="grid gap-4">
          <h2 className="text-sm font-medium">2. Enter the code from your app</h2>
          {confirm.isError ? <ConfirmFailure error={confirm.error} /> : null}
          <CodeField value={code} onChange={setCode} error={codeError} />
          <Button type="submit" className="w-full" pending={confirm.isPending}>
            {confirm.isPending ? 'Checking' : 'Finish setup'}
          </Button>
        </form>
      </div>
    </AuthCard>
  );
}
