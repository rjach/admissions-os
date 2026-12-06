import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn';

/** The look every text control shares: border, focus ring, invalid state. */
export const fieldSurface = cn(
  'border-input bg-background w-full min-w-0 rounded-md border text-sm',
  'shadow-[0_1px_1px_oklch(0_0_0/0.03)] dark:bg-white/[0.025]',
  'transition-[border-color,box-shadow] duration-150 outline-none',
  'placeholder:text-faint-foreground hover:border-foreground/20',
  'focus-visible:border-ring focus-visible:ring-ring/25 focus-visible:ring-[3px] focus-visible:outline-none',
  'aria-invalid:border-destructive/70 aria-invalid:focus-visible:ring-destructive/20',
  'disabled:cursor-not-allowed disabled:opacity-50',
);

type InputProps = ComponentProps<'input'> & {
  /** An icon or short text inside the field, before the value. */
  leading?: ReactNode;
  /** An icon, unit or button inside the field, after the value. */
  trailing?: ReactNode;
};

/** A single-line text field. Base size on phones stops iOS zooming in on focus. */
export function Input({ className, leading, trailing, ...props }: InputProps) {
  const input = (
    <input
      data-slot="input"
      className={cn(
        fieldSurface,
        'h-(--control-h) px-3 max-md:text-base',
        'file:text-foreground file:border-0 file:bg-transparent file:text-sm file:font-medium',
        leading ? 'pl-9' : null,
        trailing ? 'pr-10' : null,
        className,
      )}
      {...props}
    />
  );
  if (!leading && !trailing) return input;
  return (
    <div className="relative w-full">
      {leading ? (
        <span className="text-faint-foreground pointer-events-none absolute inset-y-0 left-3 flex items-center [&_svg]:size-4">
          {leading}
        </span>
      ) : null}
      {input}
      {trailing ? (
        <span className="text-muted-foreground absolute inset-y-0 right-1.5 flex items-center [&_svg]:size-4">
          {trailing}
        </span>
      ) : null}
    </div>
  );
}

/** A multi-line text field that grows with what is typed, up to a limit. */
export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        fieldSurface,
        'field-sizing-content max-h-64 min-h-20 px-3 py-2 leading-relaxed max-md:text-base',
        className,
      )}
      {...props}
    />
  );
}
