import { cloneElement, type ReactElement, type ReactNode } from 'react';
import { cn } from '../lib/cn';

const tabLinkClass = cn(
  'relative flex h-10 shrink-0 items-center gap-1.5 px-1 text-[13px] font-medium whitespace-nowrap outline-none',
  'text-muted-foreground transition-colors duration-150 hover:text-foreground',
  'focus-visible:ring-ring/40 rounded-sm focus-visible:ring-[3px]',
  'after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-transparent',
  'aria-[current=page]:text-foreground aria-[current=page]:after:bg-primary',
  "[&_svg:not([class*='size-'])]:size-3.5 [&_svg]:shrink-0",
  'pointer-coarse:h-11',
);

/**
 * A row of links between views of one record, such as a student's Overview,
 * Profile and Timeline. Each view has its own address, so it can be linked,
 * opened in a new tab and reached with the back button. Scrolls sideways on a
 * phone instead of wrapping.
 */
export function TabBar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className="-mx-4 mb-6 border-b px-4 sm:mx-0 sm:px-0">
      <ul className="relative flex gap-5 overflow-x-auto [scrollbar-width:none]">{children}</ul>
    </nav>
  );
}

/**
 * One link in a TabBar. Pass the router's Link as the child: the router marks
 * the current one with `aria-current="page"`, which draws the underline.
 */
export function TabBarItem({
  children,
}: {
  children: ReactElement<{ className?: string; children?: ReactNode }>;
}) {
  return <li className="flex">{cloneElement(children, { className: tabLinkClass })}</li>;
}
