import { cn } from '../lib/cn';
import type { ComponentType, ReactNode, SVGProps } from 'react';

interface EmptyStateProps {
  /** From the app's `@/illustrations`. Required: a state without a picture is a blank area. */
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
 * something failed. Each app keeps its ready-made states in `components/states`;
 * use this directly for a screen-specific empty state.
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
      className={cn(
        'flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-14 text-center',
        className,
      )}
    >
      <Illustration
        aria-hidden="true"
        className="text-muted-foreground mb-5 h-auto w-36 max-w-full opacity-90"
      />
      <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
      <p className="text-muted-foreground mt-1.5 max-w-sm text-[13px] leading-relaxed text-pretty">
        {description}
      </p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
