import { Field, Textarea } from '@aos/ui';

export const REASON_MIN_LENGTH = 5;
const REASON_MAX_LENGTH = 500;
export const REASON_ERROR = `Write why, in at least ${String(REASON_MIN_LENGTH)} characters`;
const DEFAULT_HINT = 'Kept in the admin audit log with your name.';

/**
 * @param reason - What the person wrote
 * @param minLength - The fewest characters the API accepts for this reason
 * @returns the error to show, or undefined when the reason is long enough
 */
export function reasonError(reason: string, minLength = REASON_MIN_LENGTH): string | undefined {
  if (reason.trim().length >= minLength) return undefined;
  return minLength === REASON_MIN_LENGTH
    ? REASON_ERROR
    : `Write why, in at least ${String(minLength)} characters`;
}

/**
 * The reason every change needs. It is kept in the admin audit log with the
 * name of the person who made the change.
 */
export function ReasonField({
  value,
  onChange,
  error,
  placeholder = 'For example: agreed on the onboarding call',
  label = 'Reason',
  hint = DEFAULT_HINT,
  maxLength = REASON_MAX_LENGTH,
}: {
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  placeholder?: string;
  label?: string;
  /** Who will read it. Say so when someone outside our staff will. */
  hint?: string;
  maxLength?: number;
}) {
  return (
    <Field
      label={label}
      hint={hint}
      aside={`${String(value.length)} / ${String(maxLength)}`}
      error={error}
    >
      <Textarea
        name="reason"
        required
        rows={2}
        maxLength={maxLength}
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </Field>
  );
}
