import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

const buttonVariants = cva(
  [
    'relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md text-sm font-medium whitespace-nowrap select-none',
    'transition-[background-color,color,box-shadow,transform,opacity] duration-150 ease-out active:scale-[0.98]',
    'focus-visible:ring-ring/40 outline-none focus-visible:ring-[3px]',
    'disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50',
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ],
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow-[inset_0_1px_0_oklch(1_0_0/0.14),0_1px_2px_oklch(0_0_0/0.12)] hover:brightness-[1.08]',
        secondary: 'bg-card text-foreground shadow-raised hover:bg-accent',
        ghost: 'text-foreground hover:bg-accent',
        quiet: 'text-muted-foreground hover:bg-accent hover:text-foreground',
        destructive:
          'bg-destructive text-destructive-foreground shadow-[inset_0_1px_0_oklch(1_0_0/0.14),0_1px_2px_oklch(0_0_0/0.12)] hover:brightness-[1.08] focus-visible:ring-destructive/40',
        'destructive-ghost': 'text-destructive hover:bg-destructive/10',
        link: 'text-primary-ink h-auto px-0 underline-offset-4 hover:underline active:scale-100',
      },
      size: {
        default: 'h-(--control-h) px-3.5',
        sm: 'h-(--control-h-sm) px-2.5 text-[13px]',
        lg: 'h-11 px-5 text-[15px]',
        icon: 'size-(--control-h)',
        'icon-sm': 'size-(--control-h-sm)',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

/** A small spinning ring for work in progress. Hidden from screen readers; say it in text. */
function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block size-3.5 animate-spin rounded-full border-[1.5px] border-current border-r-transparent',
        className,
      )}
    />
  );
}

type ButtonProps = ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    /** Shows a spinner and blocks clicks. Keep the label: it tells a screen reader what is happening. */
    pending?: boolean;
  };

/**
 * The shadcn/ui button. `asChild` puts its look on a child such as a router
 * `Link`. Controls are 36px with a mouse and 44px on a touch screen.
 */
function Button({
  className,
  variant,
  size,
  asChild = false,
  pending = false,
  disabled,
  children,
  type,
  ...props
}: ButtonProps) {
  if (asChild) {
    return (
      <Slot.Root
        data-slot="button"
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      >
        {children}
      </Slot.Root>
    );
  }
  return (
    <button
      data-slot="button"
      type={type ?? 'button'}
      className={cn(buttonVariants({ variant, size, className }))}
      disabled={disabled ?? pending}
      aria-busy={pending || undefined}
      {...props}
    >
      {pending ? <Spinner /> : null}
      {children}
    </button>
  );
}

export { Button, buttonVariants, Spinner };
