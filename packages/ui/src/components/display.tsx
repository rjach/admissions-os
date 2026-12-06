import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn';

type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'outline';

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'bg-muted text-muted-foreground border-transparent',
  primary: 'bg-primary-soft text-primary-ink border-transparent',
  success: 'bg-success/10 text-success border-transparent',
  warning: 'bg-warning/12 text-warning border-transparent',
  danger: 'bg-destructive/10 text-destructive border-transparent',
  outline: 'text-muted-foreground',
};

/**
 * A short status word. The word carries the meaning; the colour and dot only
 * repeat it, so nothing depends on seeing colour.
 */
export function Badge({
  children,
  tone = 'neutral',
  dot = false,
  className,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span
      data-slot="badge"
      className={cn(
        'inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full border px-2 text-xs font-medium whitespace-nowrap',
        BADGE_TONES[tone],
        className,
      )}
    >
      {dot ? <span aria-hidden="true" className="size-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}

/** A key on the keyboard, for shortcut hints. */
export function Kbd({ className, ...props }: ComponentProps<'kbd'>) {
  return (
    <kbd
      className={cn(
        'border-border bg-background text-muted-foreground inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border px-1 font-sans text-[11px] font-medium',
        'shadow-[0_1px_0_var(--border)]',
        className,
      )}
      {...props}
    />
  );
}

/** A grey block in the shape of content that is still loading. */
export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn('bg-muted animate-skeleton rounded-md', className)}
      {...props}
    />
  );
}

/** Rows of skeletons for a list, with one label for screen readers. */
export function ListSkeleton({ rows = 5, label }: { rows?: number; label: string }) {
  return (
    <div role="status" aria-label={label} className="bg-card shadow-raised rounded-lg">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-3 border-b px-4 py-3.5 last:border-b-0">
          <Skeleton className="size-8 rounded-full" />
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-3.5 w-1/3" />
            <Skeleton className="h-3 w-1/2 opacity-70" />
          </div>
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

const AVATAR_HUES = [274, 255, 192, 155, 75, 32, 12, 300];

/** A stable hue per name, so the same person always gets the same colour. */
function hueFor(seed: string): number {
  let hash = 0;
  for (const character of seed) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return AVATAR_HUES[hash % AVATAR_HUES.length] ?? AVATAR_HUES[0] ?? 0;
}

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? '') : '';
  return (first + last).toUpperCase() || '?';
}

const AVATAR_SIZES = {
  sm: 'size-5 text-[9px]',
  md: 'size-7 text-[11px]',
  lg: 'size-9 text-[13px]',
};

/** Initials on a tinted circle. Decorative: the name is always written beside it. */
export function Avatar({
  name,
  size = 'md',
  shape = 'circle',
  className,
}: {
  name: string;
  size?: keyof typeof AVATAR_SIZES;
  shape?: 'circle' | 'square';
  className?: string;
}) {
  const hue = hueFor(name);
  return (
    <span
      aria-hidden="true"
      data-hue={hue}
      className={cn(
        'avatar inline-flex shrink-0 items-center justify-center font-semibold tracking-normal select-none',
        shape === 'circle' ? 'rounded-full' : 'rounded-[calc(var(--radius)-1px)]',
        AVATAR_SIZES[size],
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}

/** A thin horizontal or vertical rule. */
export function Separator({
  orientation = 'horizontal',
  className,
}: {
  orientation?: 'horizontal' | 'vertical';
  className?: string;
}) {
  return (
    <div
      role="none"
      className={cn(
        'bg-border shrink-0',
        orientation === 'horizontal' ? 'h-px w-full' : 'h-full w-px',
        className,
      )}
    />
  );
}
