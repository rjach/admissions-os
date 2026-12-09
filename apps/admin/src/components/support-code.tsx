import { Button, toast } from '@aos/ui';
import { SUPPORT_HANDOFF_CODE_SECONDS, type SupportHandoffCode } from '@aos/shared';
import { Check, Copy, ExternalLink, KeyRound, TimerOff } from 'lucide-react';
import { useEffect, useState } from 'react';

const TICK_MS = 1000;
const SECONDS_PER_MINUTE = 60;
const MS_PER_SECOND = 1000;
/** The API's code lifetime; never count longer than that, whatever this computer's clock says. */
const CODE_LIFETIME_MS = SUPPORT_HANDOFF_CODE_SECONDS * MS_PER_SECOND;
/** The same lifetime, said in minutes. */
export const CODE_LIFETIME_MINUTES = Math.round(SUPPORT_HANDOFF_CODE_SECONDS / SECONDS_PER_MINUTE);

/**
 * Whether the sign-in address from the API is one to offer as a link. The API
 * builds it from its configured staff app origin; anything else is shown as text only.
 */
export function isSignInAddress(address: string): boolean {
  try {
    const { protocol } = new URL(address);
    return protocol === 'https:' || protocol === 'http:';
  } catch {
    return false;
  }
}

function SignInAddress({ address }: { address: string }) {
  if (!isSignInAddress(address)) {
    return <span className="font-mono break-all">{address}</span>;
  }
  return (
    <a
      href={address}
      target="_blank"
      // The staff app opens on its own; it must not reach back into this page.
      rel="noopener noreferrer"
      className="text-primary-ink inline-flex items-center gap-1 font-medium break-all underline underline-offset-2"
    >
      {address}
      <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
    </a>
  );
}

/**
 * When the code stops working, on this computer's clock: the API's expiry,
 * capped at the shared code lifetime from when the answer arrived.
 */
export function codeDeadline(expiresAt: string, receivedAt: number): number {
  const untilExpiry = Math.max(0, Date.parse(expiresAt) - receivedAt);
  return receivedAt + Math.min(untilExpiry, CODE_LIFETIME_MS);
}

/** @returns `m:ss` for the time left */
export function formatCountdown(msLeft: number): string {
  const seconds = Math.max(0, Math.ceil(msLeft / MS_PER_SECOND));
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  return `${String(minutes)}:${String(seconds % SECONDS_PER_MINUTE).padStart(2, '0')}`;
}

/**
 * The one-time code, shown once, large and copyable, with the time it has
 * left. It lives only in this component's memory: never in a URL, storage or
 * the page title. When the time is up the code is hidden for good.
 */
export function SupportCode({
  handoff,
  receivedAt,
}: {
  handoff: SupportHandoffCode;
  receivedAt: number;
}) {
  const deadline = codeDeadline(handoff.expiresAt, receivedAt);
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const expired = now >= deadline;

  useEffect(() => {
    if (expired) return;
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(timer);
  }, [expired]);

  if (expired) {
    return (
      <div role="status" className="bg-muted flex items-start gap-3 rounded-lg p-4 text-[13px]">
        <TimerOff aria-hidden="true" className="text-muted-foreground mt-0.5 size-4 shrink-0" />
        <p>
          This code has run out and can no longer be used. Open the session again for a new one.
        </p>
      </div>
    );
  }

  function copy() {
    void navigator.clipboard.writeText(handoff.code).then(
      () => {
        setCopied(true);
        toast.success('Code copied');
      },
      () => toast.error('Could not copy. Type the code instead.'),
    );
  }

  return (
    <div className="bg-card shadow-raised grid gap-4 rounded-lg p-4">
      <div className="flex items-start gap-3">
        <span className="bg-primary-soft text-primary-ink flex size-8 shrink-0 items-center justify-center rounded-full">
          <KeyRound aria-hidden="true" className="size-4" />
        </span>
        <div className="text-muted-foreground grid gap-1 text-[13px] leading-snug">
          <p>
            Type this code on the staff app’s support sign-in page. It works once. It is shown only
            here and cannot be shown again.
          </p>
          <p>
            <span className="sr-only">Staff app sign-in page: </span>
            <SignInAddress address={handoff.signInUrl} />
          </p>
        </div>
      </div>
      <p
        aria-label="One-time code"
        className="bg-muted rounded-md px-3 py-4 text-center font-mono text-2xl font-semibold tracking-[0.12em] break-all select-all sm:text-3xl"
      >
        {handoff.code}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground tabular text-[13px]" aria-live="off">
          {`Works for ${formatCountdown(deadline - now)} more`}
        </p>
        <Button size="sm" variant={copied ? 'secondary' : 'default'} onClick={copy}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy code'}
        </Button>
      </div>
    </div>
  );
}
