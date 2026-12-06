import type { ComponentProps, ReactNode } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface TextFieldProps extends Omit<ComponentProps<typeof Input>, 'id'> {
  id: string;
  label: string;
  /** Guidance shown under the field at all times, such as a length rule. */
  hint?: string;
  /** Shown under the field and announced. Setting it marks the field invalid. */
  error?: string | undefined;
}

/**
 * A labelled input with its hint and error tied to it through
 * `aria-describedby`, so a screen reader reads them with the field.
 */
export function TextField({ id, label, hint, error, ...inputProps }: TextFieldProps) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ');
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...inputProps}
      />
      {hint ? (
        <p id={hintId} className="text-muted-foreground text-sm">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** A message about the whole form, announced as soon as it appears. */
export function FormMessage({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="border-destructive/50 text-destructive rounded-md border p-3 text-sm"
    >
      {children}
    </div>
  );
}
