import { type SensitiveStudentField } from '@aos/shared';
import { Button, formatIsoDate } from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff } from 'lucide-react';
import { useEffect } from 'react';
import { CopyButton } from '@/components/copy-button';
import { studentKeys } from '@/lib/students-api';
import { revealStudentField } from '@/lib/students-actions';

/** A revealed value hides itself after this long, so it is not left on a screen in a busy office. */
const REVEAL_LIFETIME_MS = 60_000;
const MASK = '••••••••';

/**
 * A sensitive value, masked until the person asks to see it. Each reveal is a
 * request the API audits; the value is held only by this control and is gone
 * when hidden, on leaving the screen, or after a minute.
 */
export function SensitiveValue({
  studentId,
  field,
  label,
  isSet,
  canReveal,
  copyable = false,
}: {
  studentId: string;
  field: SensitiveStudentField;
  /** What the value is, for the button's name: "date of birth". */
  label: string;
  isSet: boolean;
  canReveal: boolean;
  /**
   * Offers a copy button while the value is shown, for the application pack.
   * The value is copied as stored (a date as `YYYY-MM-DD`) and shown that way.
   */
  copyable?: boolean;
}) {
  const queryClient = useQueryClient();
  const reveal = useMutation({
    mutationFn: () => revealStudentField(studentId, field),
    // The reveal is on the timeline now.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: studentKeys.timeline(studentId) }),
  });
  const shown = reveal.data;
  const hide = reveal.reset;

  useEffect(() => {
    if (!shown) return;
    const timer = window.setTimeout(hide, REVEAL_LIFETIME_MS);
    return () => window.clearTimeout(timer);
  }, [shown, hide]);

  if (!isSet) return <span className="text-muted-foreground font-normal">Not recorded</span>;

  const value = shown?.value ?? null;
  const display =
    value === null ? MASK : field === 'dateOfBirth' && !copyable ? formatIsoDate(value) : value;

  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className={shown ? 'font-mono' : 'text-muted-foreground tracking-widest'}>
        {display}
      </span>
      {copyable && value !== null ? (
        <CopyButton value={value} label="Copy" size="sm" accessibleLabel={`Copy the ${label}`} />
      ) : null}
      {canReveal ? (
        shown ? (
          <Button
            variant="quiet"
            size="sm"
            onClick={() => reveal.reset()}
            aria-label={`Hide the ${label}`}
          >
            <EyeOff aria-hidden="true" />
            Hide
          </Button>
        ) : (
          <Button
            variant="quiet"
            size="sm"
            pending={reveal.isPending}
            onClick={() => reveal.mutate()}
            aria-label={`Show the ${label}`}
          >
            <Eye aria-hidden="true" />
            Show
          </Button>
        )
      ) : null}
      {reveal.isError ? (
        <span role="alert" className="text-destructive text-[13px] font-normal">
          Could not show it. Try again.
        </span>
      ) : null}
    </span>
  );
}
