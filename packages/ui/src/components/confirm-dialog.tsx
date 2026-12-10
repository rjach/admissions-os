import { AlertDialog as AlertPrimitive } from 'radix-ui';
import { useRef, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { focusOriginNow, returnFocusNear, type FocusOrigin } from '../lib/focus-return';
import { Button } from './button';

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** What will happen, in plain words. Name the person or thing affected. */
  description: ReactNode;
  confirmLabel: string;
  /** Said while the action runs, such as "Signing out". */
  pendingLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'destructive';
  pending?: boolean;
  onConfirm: () => void;
  /** Extra content between the description and the buttons: a reason field, an error. */
  children?: ReactNode;
  icon?: ReactNode;
}

/**
 * Asks before an action that is hard to undo or leaves the page. The safe
 * choice has focus first, so Enter never confirms by accident. Escape and the
 * cancel button close it unless the action is already running. When it
 * closes, focus goes back to the button that opened it, or, when the action
 * replaced or removed that button, to the nearest control or heading nearby.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  pendingLabel,
  cancelLabel = 'Cancel',
  tone = 'default',
  pending = false,
  onConfirm,
  children,
  icon,
}: ConfirmDialogProps) {
  const origin = useRef<FocusOrigin | null>(null);
  return (
    <AlertPrimitive.Root open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <AlertPrimitive.Portal>
        <AlertPrimitive.Overlay className="bg-overlay motion-fade fixed inset-0 z-50 backdrop-blur-[2px]" />
        <AlertPrimitive.Content
          onOpenAutoFocus={() => {
            // Still the element the person used to open the dialog.
            origin.current = focusOriginNow();
          }}
          onCloseAutoFocus={(event) => {
            // Radix returns focus to a Trigger; these dialogs are opened by the caller's own button.
            event.preventDefault();
            if (origin.current) returnFocusNear(origin.current);
          }}
          className={cn(
            'bg-popover text-popover-foreground shadow-overlay motion-dialog fixed z-50 grid gap-5 p-6 outline-none',
            'inset-x-0 bottom-0 rounded-t-xl pb-[max(1.5rem,env(safe-area-inset-bottom))]',
            'sm:inset-auto sm:top-[18vh] sm:left-1/2 sm:w-[calc(100%-2rem)] sm:max-w-sm sm:-translate-x-1/2 sm:rounded-xl sm:pb-6',
          )}
        >
          <div className="grid gap-3">
            {icon ? (
              <span
                aria-hidden="true"
                className={cn(
                  'flex size-9 items-center justify-center rounded-full [&_svg]:size-[18px]',
                  tone === 'destructive'
                    ? 'bg-destructive/10 text-destructive'
                    : 'bg-primary-soft text-primary-ink',
                )}
              >
                {icon}
              </span>
            ) : null}
            <div className="grid gap-1.5">
              <AlertPrimitive.Title className="text-[15px] leading-tight font-semibold tracking-[-0.01em]">
                {title}
              </AlertPrimitive.Title>
              <AlertPrimitive.Description className="text-muted-foreground text-sm leading-relaxed">
                {description}
              </AlertPrimitive.Description>
            </div>
          </div>
          {children}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertPrimitive.Cancel asChild>
              <Button variant="secondary" disabled={pending}>
                {cancelLabel}
              </Button>
            </AlertPrimitive.Cancel>
            <Button
              variant={tone === 'destructive' ? 'destructive' : 'default'}
              pending={pending}
              onClick={onConfirm}
            >
              {pending && pendingLabel ? pendingLabel : confirmLabel}
            </Button>
          </div>
        </AlertPrimitive.Content>
      </AlertPrimitive.Portal>
    </AlertPrimitive.Root>
  );
}
