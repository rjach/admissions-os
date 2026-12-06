import type { ComponentType, ReactNode, SVGProps } from 'react';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  /** From `@/illustrations`. Required: a state without a picture is a blank area. */
  illustration: ComponentType<SVGProps<SVGSVGElement>>;
  /** What is the case, in a few words. */
  title: string;
  /** Why, and what the person can do about it. */
  description: string;
  /** The one thing to do next, usually a button or a link. */
  action?: ReactNode;
  className?: string;
}

/**
 * The single layout for "nothing to show": no records, not found, no access,
 * something failed. Use the ready-made states in `components/states` where
 * one fits, and this directly for a screen-specific empty state.
 */
export function EmptyState({
  illustration: Illustration,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      role="status"
      className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}
    >
      <Illustration aria-hidden="true" className="text-foreground mb-6 h-auto w-48 max-w-full" />
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-muted-foreground mt-2 max-w-sm text-sm">{description}</p>
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
