import { Button } from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { Eye, EyeOff } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';

/** A revealed value hides itself after this long, so it is not left on a screen in a busy office. */
const REVEAL_LIFETIME_MS = 60_000;
const MASK = '••••••••';

/**
 * A sealed value on a visa case, masked until the person asks to see it.
 * Each reveal is a request the API audits; the value is held only by this
 * control and is gone when hidden, on leaving the screen, or after a minute.
 */
export function SealedValue<Revealed>({
  label,
  isSet,
  canReveal,
  reveal,
  render,
}: {
  /** What the value is, for the button's name: "health examination". */
  label: string;
  isSet: boolean;
  canReveal: boolean;
  reveal: () => Promise<Revealed>;
  render: (value: Revealed) => ReactNode;
}) {
  const shown = useMutation({ mutationFn: reveal });
  const value = shown.data;
  const hide = shown.reset;

  useEffect(() => {
    if (value === undefined) return;
    const timer = window.setTimeout(hide, REVEAL_LIFETIME_MS);
    return () => window.clearTimeout(timer);
  }, [value, hide]);

  if (!isSet) return <span className="text-muted-foreground font-normal">Not recorded</span>;

  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {value === undefined ? (
        <span className="text-muted-foreground tracking-widest" aria-label={`${label} hidden`}>
          {MASK}
        </span>
      ) : (
        <span>{render(value)}</span>
      )}
      {canReveal ? (
        value === undefined ? (
          <Button
            variant="quiet"
            size="sm"
            pending={shown.isPending}
            onClick={() => shown.mutate()}
            aria-label={`Show the ${label}`}
          >
            <Eye aria-hidden="true" />
            Show
          </Button>
        ) : (
          <Button variant="quiet" size="sm" onClick={hide} aria-label={`Hide the ${label}`}>
            <EyeOff aria-hidden="true" />
            Hide
          </Button>
        )
      ) : null}
      {shown.isError ? (
        <span role="alert" className="text-destructive text-[13px] font-normal">
          Could not show it. Try again.
        </span>
      ) : null}
    </span>
  );
}
