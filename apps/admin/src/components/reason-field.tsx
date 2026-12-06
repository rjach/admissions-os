import { Field } from '@/components/field';
import { Textarea } from '@/components/ui/input';

export const REASON_MIN_LENGTH = 5;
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
}: {
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
}) {
  return (
    <Field
      label="Reason"
      hint="Required. Kept in the admin audit log with your name."
      error={error}
    >
      <Textarea
        name="reason"
        required
        maxLength={500}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
    </Field>
  );
}
