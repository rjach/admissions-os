import { type CompleteWhatsAppConnectBody } from '@aos/shared';
import { Button, buttonVariants, EmptyState, Skeleton } from '@aos/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { AllDoneIllustration, ErrorIllustration, NotFoundIllustration } from '@/illustrations';
import { connectCompleteFailureText } from '@/lib/inbox-errors';
import { CONNECT_FAILURE_FALLBACK, CONNECT_FAILURE_TEXT } from '@/lib/inbox-labels';
import { completeWhatsAppConnect, whatsAppSettingsQueryOptions } from '@/lib/whatsapp-api';

/** What Meta sent back to this page. The code never leaves this module's memory but to the API. */
export type ConnectReturn =
  { kind: 'code'; body: CompleteWhatsAppConnectBody } | { kind: 'cancelled' } | { kind: 'missing' };

/**
 * Reads Meta's answer from the address once. Meta adds `error` when the
 * person cancelled or Meta refused.
 *
 * @param searchStr - The raw query string, so a code is never parsed as a number
 */
export function readConnectReturn(searchStr: string): ConnectReturn {
  const params = new URLSearchParams(searchStr);
  const code = params.get('code');
  const state = params.get('state');
  if (params.has('error')) return { kind: 'cancelled' };
  if (!code || !state) return { kind: 'missing' };
  return { kind: 'code', body: { code, state } };
}

const settingsLink = (
  <Link to="/settings/whatsapp" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
    Go to WhatsApp settings
  </Link>
);

function Waiting({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className="bg-card shadow-raised grid gap-3 rounded-lg p-6"
    >
      <p className="text-sm font-medium">{label}</p>
      <p className="text-muted-foreground text-[13px]">
        This usually takes less than a minute. Keep this window open.
      </p>
      <Skeleton className="h-2 w-full" aria-hidden="true" />
    </div>
  );
}

/** After the API took the code: waits for the job's outcome for this attempt. */
function Outcome({ attemptId }: { attemptId: string }) {
  const settings = useQuery(whatsAppSettingsQueryOptions());
  const attempt =
    settings.data?.latestAttempt?.id === attemptId ? settings.data.latestAttempt : null;
  if (settings.isError) {
    return (
      <EmptyState
        illustration={ErrorIllustration}
        title="Could not check the connection"
        description="Meta’s answer was received. Check WhatsApp settings in a minute to see whether the number connected."
        action={settingsLink}
      />
    );
  }
  if (attempt?.status === 'connected') {
    return (
      <EmptyState
        illustration={AllDoneIllustration}
        title="WhatsApp connected"
        description={
          attempt.connectedCount === 1
            ? 'One number is connected. Its messages now arrive in the Inbox. You can close this window.'
            : `${String(attempt.connectedCount)} numbers are connected. Their messages now arrive in the Inbox. You can close this window.`
        }
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button size="sm" onClick={() => window.close()}>
              Close this window
            </Button>
            {settingsLink}
          </div>
        }
      />
    );
  }
  if (attempt?.status === 'failed') {
    return (
      <EmptyState
        illustration={ErrorIllustration}
        title="The connection did not finish"
        description={
          attempt.errorCode
            ? (CONNECT_FAILURE_TEXT[attempt.errorCode] ?? CONNECT_FAILURE_FALLBACK)
            : CONNECT_FAILURE_FALLBACK
        }
        action={settingsLink}
      />
    );
  }
  return <Waiting label="Connecting your number" />;
}

/**
 * Finishes Embedded Signup: posts Meta's code and state to the API exactly
 * once, then waits for the outcome. The caller has already taken the code
 * out of the address.
 */
export function ConnectCallback({ received }: { received: ConnectReturn }) {
  const posted = useRef(false);
  const { mutate, ...complete } = useMutation({ mutationFn: completeWhatsAppConnect });

  useEffect(() => {
    // The state is single use, so a second post (a re-render, a remount) would only fail.
    if (received.kind !== 'code' || posted.current) return;
    posted.current = true;
    mutate(received.body);
  }, [received, mutate]);

  if (received.kind === 'cancelled') {
    return (
      <EmptyState
        illustration={ErrorIllustration}
        title="Connection cancelled"
        description="Meta did not return a code, so nothing was connected. Start again from WhatsApp settings when you are ready."
        action={settingsLink}
      />
    );
  }
  if (received.kind === 'missing') {
    return (
      <EmptyState
        illustration={NotFoundIllustration}
        title="Nothing to finish here"
        description="This page finishes connecting a WhatsApp number after Meta’s window. Start from WhatsApp settings."
        action={settingsLink}
      />
    );
  }
  if (complete.isError) {
    return (
      <EmptyState
        illustration={ErrorIllustration}
        title="The connection did not finish"
        description={connectCompleteFailureText(complete.error)}
        action={settingsLink}
      />
    );
  }
  if (complete.data) return <Outcome attemptId={complete.data.attemptId} />;
  return <Waiting label="Finishing the connection" />;
}
