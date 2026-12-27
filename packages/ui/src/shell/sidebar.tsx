import { PanelLeft, Search } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { cloneElement, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { Logo } from '../brand/logo';
import { Kbd } from '../components/display';
import { SheetContent, Tooltip } from '../components/overlays';
import { cn } from '../lib/cn';
import { modifierKeyLabel } from '../lib/platform';
import { transitions } from '../motion';
import { InSheet, useShell, useSidebarCollapsed } from './shell-context';

const EXPANDED_WIDTH = 240;
const COLLAPSED_WIDTH = 52;

function SidebarBody({ children }: { children: ReactNode }) {
  return <div className="flex h-full min-h-0 flex-col">{children}</div>;
}

/**
 * The left sidebar: the only navigation. On a desk screen it is a column that
 * can shrink to icons; on a phone it slides in as a sheet from the menu button.
 */
export function Sidebar({ children, label }: { children: ReactNode; label: string }) {
  const { collapsed, mobileOpen, setMobileOpen } = useShell();
  return (
    <>
      <motion.nav
        aria-label={label}
        initial={false}
        animate={{ width: collapsed ? COLLAPSED_WIDTH : EXPANDED_WIDTH }}
        transition={transitions.panel}
        data-collapsed={collapsed || undefined}
        className="bg-sidebar text-sidebar-foreground sticky top-0 hidden h-dvh shrink-0 overflow-hidden md:block print:hidden!"
      >
        <SidebarBody>{children}</SidebarBody>
      </motion.nav>
      <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent aria-describedby={undefined}>
          <DialogPrimitive.Title className="sr-only">{label}</DialogPrimitive.Title>
          <nav aria-label={label} className="h-full">
            <InSheet>
              <SidebarBody>{children}</SidebarBody>
            </InSheet>
          </nav>
        </SheetContent>
      </DialogPrimitive.Root>
    </>
  );
}

export function SidebarHeader({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-1 px-2 pt-2.5 pb-2">{children}</div>;
}

/** The product name at the top of the sidebar. With icons only, just the mark shows. */
export function SidebarBrand({ product }: { product?: string }) {
  const collapsed = useSidebarCollapsed();
  return (
    <div className="flex h-11 items-center px-1.5">
      <Logo markOnly={collapsed} {...(product ? { product } : {})} />
    </div>
  );
}

export function SidebarContent({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-5 overflow-x-hidden overflow-y-auto px-2 py-2">
      {children}
    </div>
  );
}

export function SidebarFooter({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-1 p-2">{children}</div>;
}

/** A labelled group of links. The label hides when the sidebar shows icons only. */
export function SidebarSection({ label, children }: { label?: string; children: ReactNode }) {
  const collapsed = useSidebarCollapsed();
  return (
    <div className="grid gap-px">
      {label ? (
        <div className="relative h-6">
          <AnimatePresence initial={false}>
            {collapsed ? (
              <motion.span
                key="rule"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="bg-sidebar-border absolute inset-x-2 top-3 h-px"
              />
            ) : (
              <motion.span
                key="label"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="text-faint-foreground absolute inset-0 flex items-center px-2 text-xs font-medium whitespace-nowrap"
              >
                {label}
              </motion.span>
            )}
          </AnimatePresence>
        </div>
      ) : null}
      <ul className="grid gap-px">{children}</ul>
    </div>
  );
}

export const sidebarItemClass = cn(
  'group/item relative flex h-8 w-full items-center gap-2.5 rounded-md px-2 text-[13px] font-medium whitespace-nowrap outline-none',
  'text-sidebar-foreground transition-colors duration-100 hover:bg-sidebar-active/70 hover:text-foreground',
  'focus-visible:ring-ring/40 focus-visible:ring-[3px]',
  'data-[status=active]:bg-sidebar-active data-[status=active]:text-foreground aria-[current=page]:bg-sidebar-active aria-[current=page]:text-foreground',
  "[&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0 [&_svg]:text-faint-foreground group-hover/item:[&_svg]:text-muted-foreground",
  'data-[status=active]:[&_svg]:text-foreground aria-[current=page]:[&_svg]:text-foreground',
  'pointer-coarse:h-11',
);

/**
 * One link in the sidebar. Pass the router's Link as the child: its active
 * state styles the row. With icons only, the label moves into a tooltip.
 */
export function SidebarItem({
  icon,
  label,
  badge,
  children,
}: {
  icon: ReactNode;
  label: string;
  badge?: ReactNode;
  /** The link element, such as `<Link to="/team" />`. It gets the row's look and content. */
  children: ReactElement<{ className?: string; onClick?: () => void; children?: ReactNode }>;
}) {
  const collapsed = useSidebarCollapsed();
  const { setMobileOpen } = useShell();
  const row = cloneElement(children, {
    className: sidebarItemClass,
    onClick: () => setMobileOpen(false),
    ...(collapsed ? { 'aria-label': label } : {}),
    children: (
      <>
        {icon}
        <span className={cn('truncate', collapsed && 'sr-only')}>{label}</span>
        {badge && !collapsed ? <span className="ml-auto">{badge}</span> : null}
      </>
    ),
  });
  return (
    <li>
      {collapsed ? (
        <Tooltip label={label} side="right">
          {row}
        </Tooltip>
      ) : (
        row
      )}
    </li>
  );
}

/** A button styled as a sidebar row, for actions rather than places. */
export function SidebarButton({
  icon,
  label,
  shortcut,
  className,
  ...props
}: ComponentProps<'button'> & { icon: ReactNode; label: string; shortcut?: string[] }) {
  const collapsed = useSidebarCollapsed();
  const button = (
    <button
      type="button"
      className={cn(sidebarItemClass, className)}
      aria-label={collapsed ? label : undefined}
      {...props}
    >
      {icon}
      <span className={cn('truncate', collapsed && 'sr-only')}>{label}</span>
      {shortcut && !collapsed ? (
        <span className="ml-auto flex gap-0.5 opacity-80">
          {shortcut.map((key) => (
            <Kbd key={key} className="bg-transparent">
              {key}
            </Kbd>
          ))}
        </span>
      ) : null}
    </button>
  );
  return collapsed ? (
    <Tooltip label={label} side="right" {...(shortcut ? { shortcut } : {})}>
      {button}
    </Tooltip>
  ) : (
    button
  );
}

/** Opens the command menu. Shown under the workspace name, like Linear and Notion. */
export function SidebarSearch() {
  const { setCommandOpen, setMobileOpen } = useShell();
  return (
    <SidebarButton
      icon={<Search aria-hidden="true" />}
      label="Search and commands"
      shortcut={[modifierKeyLabel(), 'K']}
      onClick={() => {
        setMobileOpen(false);
        setCommandOpen(true);
      }}
    />
  );
}

/** Shows or hides the sidebar: shrinks it on a desk screen, opens the sheet on a phone. */
export function SidebarTrigger({ className }: { className?: string }) {
  const { collapsed, toggleCollapsed, setMobileOpen } = useShell();
  const label = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
  return (
    <>
      <button
        type="button"
        aria-label="Open menu"
        onClick={() => setMobileOpen(true)}
        className={cn(
          'text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring/40 inline-flex size-11 items-center justify-center rounded-md outline-none focus-visible:ring-[3px] md:hidden',
          className,
        )}
      >
        <PanelLeft aria-hidden="true" className="size-[18px]" />
      </button>
      <Tooltip label={label} shortcut={[modifierKeyLabel(), '\\']} side="bottom">
        <button
          type="button"
          aria-label={label}
          aria-expanded={!collapsed}
          onClick={toggleCollapsed}
          className={cn(
            'text-faint-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring/40 hidden size-7 items-center justify-center rounded-md outline-none focus-visible:ring-[3px] md:inline-flex',
            className,
          )}
        >
          <PanelLeft aria-hidden="true" className="size-4" />
        </button>
      </Tooltip>
    </>
  );
}
