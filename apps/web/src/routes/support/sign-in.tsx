import { MEMBER_SESSION_ACTIVE_MESSAGE, SUPPORT_HANDOFF_CODE_SECONDS } from '@aos/shared';
import { AuthLayout, Button, Field, FormMessage, Input, useLiveErrors } from '@aos/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { ApiError } from '@/lib/api-client';
import { signOut } from '@/lib/auth-api';
import { parseSupportCode, startSupportSession } from '@/lib/auth-actions';
import { sessionKeys, sessionQueryOptions } from '@/lib/session';
import { pageHead } from '@/lib/page-title';

interface SupportSignInSearch {
  /** Set when a support session ended and the app brought the person back here. */
  ended?: true;
}

/**
 * `/support/sign-in`: where a person at Admissions OS types the one-time code
 * from the admin portal, to read one organisation's records with its owner's
 * approval. Not linked from the ordinary sign-in screen.
 */
export const Route = createFileRoute('/support/sign-in')({
  head: () => pageHead('Support sign-in'),
  validateSearch: (raw: Record<string, unknown>): SupportSignInSearch =>
    raw.ended === true ? { ended: true } : {},
  component: SupportSignInScreen,
});

const ENDED_MESSAGE = 'Your support session has ended. Enter a new code to read again.';

const CODE_FORMAT_ERROR = 'Enter the 12-letter code as shown, such as ABCD-EFGH-JKMN.';
const CODE_MAX_LENGTH = 16;
const SECONDS_PER_MINUTE = 60;
/** The API's code lifetime, said in minutes. */
const CODE_MINUTES = Math.round(SUPPORT_HANDOFF_CODE_SECONDS / SECONDS_PER_MINUTE);

function failureMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'member_session_active') {
    return MEMBER_SESSION_ACTIVE_MESSAGE;
  }
  if (error instanceof ApiError && error.code === 'unauthenticated') {
    return 'The code is wrong, already used or expired. Open the session again in the admin portal for a new code.';
  }
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'This support access is not approved any more, or has ended. Ask the owner for a new approval.';
  }
  if (error instanceof ApiError && error.code === 'rate_limited') {
    return 'Too many attempts from this device. Wait a minute, then try again.';
  }
  return 'Could not check the code. Check your connection and try again.';
}

function SupportSignInScreen() {
  // A member signed in in this browser keeps their session: the API refuses a
  // code over it, so the page asks them to sign out first instead of offering one.
  const { data: session } = useQuery(sessionQueryOptions);
  if (session && !session.support) return <MemberSignedIn />;
  return <SupportCodeForm />;
}

function MemberSignedIn() {
  const queryClient = useQueryClient();
  const end = useMutation({
    mutationFn: signOut,
    onSuccess: () => queryClient.setQueryData(sessionKeys.current(), null),
  });
  return (
    <AuthLayout title="Support sign-in" description={MEMBER_SESSION_ACTIVE_MESSAGE}>
      <div className="grid gap-4">
        {end.isError ? (
          <FormMessage>Could not sign out. Check your connection and try again.</FormMessage>
        ) : null}
        <Button className="w-full" pending={end.isPending} onClick={() => end.mutate()}>
          {end.isPending ? 'Signing out' : 'Sign out of your account'}
        </Button>
      </div>
    </AuthLayout>
  );
}

function SupportCodeForm() {
  const { ended } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [typed, setTyped] = useState('');
  const [codeError, setCodeError] = useLiveErrors<string | undefined>(undefined, codeErrorNow, [
    typed,
  ]);
  const start = useMutation({
    mutationFn: startSupportSession,
    onSuccess: async () => {
      // A new session begins: nothing cached before this moment belongs to it.
      queryClient.clear();
      await navigate({ to: '/', replace: true });
    },
    onError: (error) => {
      setTyped('');
      // Signed in in another tab since this page loaded: read the session so the page says so.
      if (error instanceof ApiError && error.code === 'member_session_active') {
        void queryClient.invalidateQueries({ queryKey: sessionKeys.current() });
      }
    },
  });

  /** The check on what is on screen now. */
  function codeErrorNow(): string | undefined {
    return parseSupportCode(typed) ? undefined : CODE_FORMAT_ERROR;
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = parseSupportCode(typed);
    const next = codeErrorNow();
    setCodeError(next);
    if (!code) return;
    start.mutate(code);
  }

  return (
    <AuthLayout
      title="Support sign-in"
      description={`For Admissions OS support staff. Enter the one-time code from the admin portal. It works once, for ${String(CODE_MINUTES)} minutes.`}
      footer="A support session can only read, and every page it opens is recorded in the organisation’s audit log."
    >
      <form noValidate onSubmit={handleSubmit} className="grid gap-4">
        {start.isError ? (
          <FormMessage>{failureMessage(start.error)}</FormMessage>
        ) : ended ? (
          <p role="status" className="text-sm">
            {ENDED_MESSAGE}
          </p>
        ) : null}
        <Field label="Support code" error={codeError}>
          <Input
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={CODE_MAX_LENGTH}
            autoFocus
            placeholder="ABCD-EFGH-JKMN"
            className="tabular h-11 text-center font-mono text-lg tracking-[0.2em] uppercase"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </Field>
        <Button type="submit" className="w-full" pending={start.isPending}>
          {start.isPending ? 'Checking' : 'Start the support session'}
        </Button>
      </form>
    </AuthLayout>
  );
}
