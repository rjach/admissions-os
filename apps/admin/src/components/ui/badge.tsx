import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** A short status word. Never colour alone: the word carries the meaning. */
export function Badge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'strong' | 'warning';
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium',
        tone === 'strong' && 'bg-primary text-primary-foreground border-transparent',
        tone === 'warning' && 'border-destructive text-destructive',
        tone === 'neutral' && 'bg-muted text-muted-foreground',
      )}
    >
      {children}
    </span>
  );
}
