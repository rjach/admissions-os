import type { ComponentProps, ReactNode } from 'react';
import { LoaderTile } from '../brand/loader';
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

type LoadingSize = 'sm' | 'md' | 'lg';

const LOADING_LAYOUTS: Record<LoadingSize, { box: string; tile: string }> = {
  sm: { box: 'flex items-center justify-center gap-2.5 py-3', tile: 'size-6' },
  md: { box: 'grid content-center justify-items-center gap-3 py-8', tile: 'size-10' },
  lg: { box: 'grid content-center justify-items-center gap-4 py-16', tile: 'size-12' },
};

/**
 * An area that is waiting for its data: our mark at work and a caption that
 * says what is coming ("Loading remittances"). Give it the height of what it
 * stands for with `className`, so nothing jumps when the data arrives.
 *
 * @param label - What is loading, in a few words; read out once by screen readers
 * @param size - sm beside a line of text, md for a card, lg for a whole page
 */
export function LoadingState({
  label,
  size = 'md',
  className,
}: {
  label: string;
  size?: LoadingSize;
  className?: string;
}) {
  const layout = LOADING_LAYOUTS[size];
  return (
    <div
      role="status"
      aria-label={label}
      data-slot="loading-state"
      className={cn(layout.box, className)}
    >
      <LoaderTile className={layout.tile} />
      <p aria-hidden="true" className="text-muted-foreground text-[13px]">
        {label}
      </p>
    </div>
  );
}

/** The height of a list of this many rows, so the loaded list takes the same room. */
const LIST_HEIGHTS: Record<number, string> = {
  1: 'min-h-16',
  2: 'min-h-31',
  3: 'min-h-46',
  4: 'min-h-61',
  5: 'min-h-76',
  6: 'min-h-91',
  7: 'min-h-106',
  8: 'min-h-122',
};
const MAX_LIST_ROWS = 8;

/**
 * A list card waiting for its rows.
 *
 * @param rows - How many rows the loaded list usually shows (1 to 8)
 * @param label - What is loading
 */
export function ListLoading({ rows = 5, label }: { rows?: number; label: string }) {
  const height = LIST_HEIGHTS[Math.min(Math.max(rows, 1), MAX_LIST_ROWS)];
  return (
    <div className={cn('bg-card shadow-raised grid rounded-lg', height)}>
      <LoadingState label={label} size={rows > 2 ? 'md' : 'sm'} />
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
