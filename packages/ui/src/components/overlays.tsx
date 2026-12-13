import { Check, ChevronRight, X } from 'lucide-react';
import {
  Dialog as DialogPrimitive,
  DropdownMenu as MenuPrimitive,
  Popover as PopoverPrimitive,
  Tooltip as TooltipPrimitive,
} from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Kbd } from './display';

/** The surface every floating panel shares: popovers, menus, select lists. */
export const floatingSurface =
  'bg-popover text-popover-foreground shadow-overlay z-50 rounded-lg outline-none';

// ---------- Popover ----------

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;

export function PopoverContent({
  className,
  align = 'start',
  sideOffset = 6,
  ...props
}: ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        className={cn(
          floatingSurface,
          'motion-pop origin-(--radix-popover-content-transform-origin) p-1',
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}

// ---------- Tooltip ----------

export function TooltipProvider(props: ComponentProps<typeof TooltipPrimitive.Provider>) {
  return <TooltipPrimitive.Provider delayDuration={350} skipDelayDuration={250} {...props} />;
}

/**
 * A short label on hover or focus, with an optional shortcut. Never the only
 * way to learn what a control does: icon buttons also carry an aria-label.
 */
export function Tooltip({
  label,
  shortcut,
  side = 'top',
  children,
}: {
  label: ReactNode;
  shortcut?: string[];
  side?: ComponentProps<typeof TooltipPrimitive.Content>['side'];
  children: ReactNode;
}) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          className={cn(
            'motion-pop z-50 flex origin-(--radix-tooltip-content-transform-origin) items-center gap-2 rounded-md px-2 py-1 text-xs font-medium',
            'bg-foreground text-background dark:bg-popover dark:text-foreground dark:shadow-overlay',
          )}
        >
          {label}
          {shortcut ? (
            <span className="flex gap-0.5">
              {shortcut.map((key) => (
                <Kbd
                  key={key}
                  className="border-background/20 bg-background/10 text-background/80 dark:border-border dark:bg-background dark:text-muted-foreground h-4 min-w-4 text-[10px] shadow-none"
                >
                  {key}
                </Kbd>
              ))}
            </span>
          ) : null}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

// ---------- Dropdown menu ----------

export const DropdownMenu = MenuPrimitive.Root;
export const DropdownMenuTrigger = MenuPrimitive.Trigger;
export const DropdownMenuGroup = MenuPrimitive.Group;
export const DropdownMenuSub = MenuPrimitive.Sub;
export const DropdownMenuRadioGroup = MenuPrimitive.RadioGroup;

export function DropdownMenuContent({
  className,
  sideOffset = 6,
  ...props
}: ComponentProps<typeof MenuPrimitive.Content>) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Content
        data-slot="dropdown-menu-content"
        sideOffset={sideOffset}
        className={cn(
          floatingSurface,
          'motion-pop relative max-h-(--radix-dropdown-menu-content-available-height) min-w-52 origin-(--radix-dropdown-menu-content-transform-origin) overflow-y-auto p-1',
          className,
        )}
        {...props}
      />
    </MenuPrimitive.Portal>
  );
}

export const menuItemClass = cn(
  'relative flex h-8 cursor-default items-center gap-2.5 rounded-[calc(var(--radius)-2px)] px-2 text-[13px] outline-none select-none',
  'text-foreground/90 data-highlighted:bg-accent data-highlighted:text-foreground',
  'data-disabled:pointer-events-none data-disabled:opacity-50',
  "[&_svg]:text-muted-foreground [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0",
  'pointer-coarse:h-11',
);

export function DropdownMenuItem({
  className,
  tone = 'default',
  shortcut,
  children,
  ...props
}: ComponentProps<typeof MenuPrimitive.Item> & {
  tone?: 'default' | 'destructive';
  shortcut?: string;
}) {
  return (
    <MenuPrimitive.Item
      className={cn(
        menuItemClass,
        tone === 'destructive' &&
          'text-destructive data-highlighted:bg-destructive/10 data-highlighted:text-destructive [&_svg]:text-destructive',
        className,
      )}
      {...props}
    >
      {children}
      {shortcut ? (
        <span className="text-faint-foreground ml-auto text-xs tracking-wide">{shortcut}</span>
      ) : null}
    </MenuPrimitive.Item>
  );
}

export function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: ComponentProps<typeof MenuPrimitive.RadioItem>) {
  return (
    <MenuPrimitive.RadioItem className={cn(menuItemClass, 'pr-8', className)} {...props}>
      {children}
      <MenuPrimitive.ItemIndicator className="absolute right-2 flex items-center">
        <Check className="text-foreground! size-3.5" aria-hidden="true" />
      </MenuPrimitive.ItemIndicator>
    </MenuPrimitive.RadioItem>
  );
}

export function DropdownMenuSubTrigger({
  className,
  children,
  ...props
}: ComponentProps<typeof MenuPrimitive.SubTrigger>) {
  return (
    <MenuPrimitive.SubTrigger
      className={cn(menuItemClass, 'data-[state=open]:bg-accent', className)}
      {...props}
    >
      {children}
      <ChevronRight aria-hidden="true" className="ml-auto size-3.5!" />
    </MenuPrimitive.SubTrigger>
  );
}

export function DropdownMenuSubContent({
  className,
  ...props
}: ComponentProps<typeof MenuPrimitive.SubContent>) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.SubContent
        className={cn(
          floatingSurface,
          'motion-pop min-w-44 origin-(--radix-dropdown-menu-content-transform-origin) p-1',
          className,
        )}
        {...props}
      />
    </MenuPrimitive.Portal>
  );
}

export function DropdownMenuLabel({
  className,
  ...props
}: ComponentProps<typeof MenuPrimitive.Label>) {
  return (
    <MenuPrimitive.Label
      className={cn('text-faint-foreground px-2 pt-2 pb-1 text-xs font-medium', className)}
      {...props}
    />
  );
}

export function DropdownMenuSeparator({ className }: { className?: string }) {
  return <MenuPrimitive.Separator className={cn('bg-border -mx-1 my-1 h-px', className)} />;
}

// ---------- Dialog ----------

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

function Overlay() {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className="bg-overlay motion-fade fixed inset-0 z-50 backdrop-blur-[2px]"
    />
  );
}

/**
 * The shadcn/ui dialog. Radix traps focus inside and returns it to the
 * trigger on close. On a phone it rises from the bottom edge.
 */
export function DialogContent({
  className,
  children,
  hideClose = false,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & { hideClose?: boolean }) {
  return (
    <DialogPrimitive.Portal>
      <Overlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          'bg-popover text-popover-foreground shadow-overlay fixed z-50 grid grid-cols-[minmax(0,1fr)] gap-5 overflow-y-auto p-6 outline-none',
          'motion-dialog inset-x-0 bottom-0 max-h-[92dvh] rounded-t-xl pb-[max(1.5rem,env(safe-area-inset-bottom))]',
          'sm:inset-auto sm:top-[14vh] sm:left-1/2 sm:max-h-[calc(100dvh-20vh)] sm:w-[calc(100%-2rem)] sm:max-w-md sm:-translate-x-1/2 sm:rounded-xl sm:pb-6',
          className,
        )}
        {...props}
      >
        {children}
        {hideClose ? null : (
          <DialogPrimitive.Close
            aria-label="Close"
            className="text-faint-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring/40 absolute top-4 right-4 inline-flex size-7 items-center justify-center rounded-md outline-none focus-visible:ring-[3px] pointer-coarse:size-11"
          >
            <X aria-hidden="true" className="size-4" />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/**
 * The part of a long dialog that scrolls, between its header and its footer.
 * It is `relative` so absolutely placed children, such as the hidden control
 * behind a choice, stay inside it; otherwise they stretch the dialog and leave
 * blank space to scroll into (learning log, 13 December 2026).
 */
export function DialogBody({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-body"
      className={cn(
        'relative -mx-1 grid max-h-[50dvh] min-h-0 gap-4 overflow-y-auto px-1',
        className,
      )}
      {...props}
    />
  );
}

export function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('grid gap-1.5 pr-8', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:justify-end',
        className,
      )}
      {...props}
    />
  );
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={cn('text-[15px] leading-tight font-semibold tracking-[-0.01em]', className)}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={cn('text-muted-foreground text-sm leading-relaxed', className)}
      {...props}
    />
  );
}

// ---------- Sheet: a panel from the edge, for the sidebar on a phone ----------

export function SheetContent({
  className,
  children,
  side = 'left',
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & { side?: 'left' | 'right' }) {
  return (
    <DialogPrimitive.Portal>
      <Overlay />
      <DialogPrimitive.Content
        data-side={side}
        className={cn(
          'bg-sidebar text-sidebar-foreground shadow-overlay motion-sheet fixed inset-y-0 z-50 flex w-[min(20rem,calc(100vw-3rem))] flex-col outline-none',
          side === 'left' ? 'left-0' : 'right-0',
          className,
        )}
        {...props}
      >
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
