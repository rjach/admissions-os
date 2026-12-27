import { CircleAlert } from 'lucide-react';
import { Label as LabelPrimitive } from 'radix-ui';
import { cloneElement, useId, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { cn } from '../lib/cn';

export function Label({ className, ...props }: ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn(
        'text-foreground flex items-center gap-1.5 text-[13px] leading-none font-medium select-none',
        'peer-disabled:opacity-50 group-data-[disabled=true]:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

interface FieldProps {
  label: ReactNode;
  /** Guidance shown under the control at all times, such as a format. */
  hint?: ReactNode;
  /** Shown under the control and announced. Setting it marks the control invalid. */
  error?: string | undefined;
  /** Shown beside the label, such as "Optional". */
  aside?: ReactNode;
  /** Fixes the control's id, for a test or a label elsewhere. Generated otherwise. */
  id?: string;
  className?: string;
  /** One control. It receives the id, the description and the invalid state from here. */
  children: ReactElement<Record<string, unknown>>;
}

/**
 * A labelled control with its hint and error tied to it through
 * `aria-describedby`, so a screen reader reads them with the field.
 */
export function Field({ label, hint, error, aside, id, className, children }: FieldProps) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const labelId = `${controlId}-label`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ');
  return (
    <div data-slot="field" className={cn('grid gap-2', className)}>
      <div className="flex items-baseline justify-between gap-2">
        <Label id={labelId} htmlFor={controlId}>
          {label}
        </Label>
        {aside ? <span className="text-faint-foreground text-xs">{aside}</span> : null}
      </div>
      {cloneElement(children, {
        id: controlId,
        // `htmlFor` names only native controls. A radio group or other div-based control needs
        // `aria-labelledby` (QA B-017). A name the control gives itself is kept.
        'aria-labelledby': namesItself(children) ? children.props['aria-labelledby'] : labelId,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': describedBy || undefined,
      })}
      {error ? (
        <p
          id={errorId}
          className="text-destructive animate-in-fade flex items-start gap-1.5 text-[13px] leading-snug"
        >
          <CircleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0" />
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-muted-foreground text-[13px] leading-snug">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function namesItself(control: ReactElement<Record<string, unknown>>): boolean {
  return (
    control.props['aria-label'] !== undefined || control.props['aria-labelledby'] !== undefined
  );
}

/** A message about the whole form, announced as soon as it appears. */
export function FormMessage({
  children,
  tone = 'error',
}: {
  children: ReactNode;
  tone?: 'error' | 'success';
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'animate-in-fade flex items-start gap-2 rounded-md border px-3 py-2.5 text-[13px] leading-snug',
        tone === 'error'
          ? 'border-destructive/25 bg-destructive/[0.06] text-destructive'
          : 'border-success/25 bg-success/[0.07] text-foreground',
      )}
    >
      <CircleAlert aria-hidden="true" className="mt-px size-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A titled group of fields inside a form, divided from the next by a rule. */
export function FieldGroup({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <fieldset
      className={cn(
        'grid gap-x-10 gap-y-4 border-t pt-6 first:border-t-0 first:pt-0 md:grid-cols-[13rem_minmax(0,1fr)]',
        className,
      )}
    >
      <div>
        <legend className="text-sm font-medium">{title}</legend>
        {description ? (
          <p className="text-muted-foreground mt-1 text-[13px] leading-snug">{description}</p>
        ) : null}
      </div>
      <div className="grid min-w-0 gap-4">{children}</div>
    </fieldset>
  );
}
