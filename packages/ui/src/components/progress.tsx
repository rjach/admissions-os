import { cn } from '../lib/cn';

/**
 * How far a task has got, such as an upload. The native `progress` element
 * carries the value to screen readers and needs no inline style for the bar,
 * so the width stays out of style objects. Without a value it shows that work
 * is under way but its size is not known.
 */
export function Progress({
  value,
  max = 100,
  label,
  className,
}: {
  /** From 0 to `max`; leave out when the amount is not known. */
  value?: number;
  max?: number;
  /** What is in progress, for screen readers: "Uploading Passport". */
  label: string;
  className?: string;
}) {
  return (
    <progress
      aria-label={label}
      max={max}
      {...(value === undefined ? {} : { value: Math.min(Math.max(value, 0), max) })}
      className={cn(
        'bg-muted h-1.5 w-full appearance-none overflow-hidden rounded-full border-0',
        '[&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary [&::-moz-progress-bar]:bg-primary',
        '[&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:transition-[width] [&::-webkit-progress-value]:duration-150',
        className,
      )}
    />
  );
}
