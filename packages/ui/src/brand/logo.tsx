import { cn } from '../lib/cn';
import logoMarkUrl from './logo-mark.svg';

const MARK_SIZE = 24;

/**
 * The mark alone: the tile with the lowercase a and its destination point.
 *
 * An image, not inline SVG: inline, every copy shares the gradient's id, and when the first
 * copy sits in a hidden element (the portal's desktop sidebar on a phone) Chrome paints the
 * others without their tile, a white glyph on white.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <img
      src={logoMarkUrl}
      alt=""
      aria-hidden="true"
      width={MARK_SIZE}
      height={MARK_SIZE}
      className={cn('size-6 shrink-0', className)}
    />
  );
}

/**
 * The mark and the name. `product` names the surface after the name, such as
 * "Admin", in a quieter weight. `markOnly` shows just the mark and keeps the
 * name for screen readers, for a sidebar shrunk to icons.
 */
export function Logo({
  product,
  markOnly = false,
  className,
}: {
  product?: string;
  markOnly?: boolean;
  className?: string;
}) {
  return (
    <span className={cn('inline-flex items-center gap-2 whitespace-nowrap', className)}>
      <LogoMark />
      <span className={cn('inline-flex items-center gap-2', markOnly && 'sr-only')}>
        <span className="text-foreground text-[15px] font-semibold tracking-[-0.015em]">
          Admissions<span className="text-muted-foreground font-medium"> OS</span>
        </span>
        {product ? (
          <span className="bg-muted text-muted-foreground rounded-[5px] px-1.5 py-0.5 text-[11px] font-medium tracking-normal">
            {product}
          </span>
        ) : null}
      </span>
    </span>
  );
}
