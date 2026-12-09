import { Button, toast } from '@aos/ui';
import { SUPPORT_HANDOFF_CODE_SECONDS, type SupportHandoffCode } from '@aos/shared';
import { Check, Copy, KeyRound, TimerOff } from 'lucide-react';
import { useEffect, useState } from 'react';

const TICK_MS = 1000;
const SECONDS_PER_MINUTE = 60;
const MS_PER_SECOND = 1000;
/** The API's code lifetime; never count longer than that, whatever this computer's clock says. */
const CODE_LIFETIME_MS = SUPPORT_HANDOFF_CODE_SECONDS * MS_PER_SECOND;
/** The same lifetime, said in minutes. */
export const CODE_LIFETIME_MINUTES = Math.round(SUPPORT_HANDOFF_CODE_SECONDS / SECONDS_PER_MINUTE);

/** Where support types the code: a path on the staff app (see the report on its origin). */
export const SUPPORT_SIGN_IN_PATH = '/support/sign-in';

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
        <p className="text-muted-foreground text-[13px] leading-snug">
          {`Type this code on the staff app’s ${SUPPORT_SIGN_IN_PATH} page. It works once. It is shown only here and cannot be shown again.`}
        </p>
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
