import { Field, Textarea } from '@aos/ui';

export const REASON_MIN_LENGTH = 5;
const REASON_MAX_LENGTH = 500;
export const REASON_ERROR = `Write why, in at least ${String(REASON_MIN_LENGTH)} characters`;

/** @returns the error to show, or undefined when the reason is long enough */
export function reasonError(reason: string): string | undefined {
  return reason.trim().length < REASON_MIN_LENGTH ? REASON_ERROR : undefined;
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
}: {
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
  placeholder?: string;
}) {
  return (
    <Field
      label="Reason"
      hint="Kept in the admin audit log with your name."
      aside={`${String(value.length)} / ${String(REASON_MAX_LENGTH)}`}
      error={error}
    >
      <Textarea
        name="reason"
        required
        rows={2}
        maxLength={REASON_MAX_LENGTH}
        placeholder={placeholder}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </Field>
  );
}
