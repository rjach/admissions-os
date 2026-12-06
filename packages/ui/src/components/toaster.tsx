import { CircleAlert, CircleCheck, Info } from 'lucide-react';
import { Toaster as Sonner, toast } from 'sonner';
import { usePreferences } from '../preferences/store';

/**
 * Where short confirmations appear: "Role changed", "Link copied". Bottom
 * right on a desk screen, bottom centre on a phone. Never the only place an
 * error is shown: errors also stay beside the thing that failed.
 */
export function Toaster() {
  const { preferences } = usePreferences();
  return (
    <Sonner
      theme={preferences.mode}
      position="bottom-right"
      gap={8}
      visibleToasts={4}
      offset={16}
      mobileOffset={12}
      icons={{
        success: <CircleCheck aria-hidden="true" className="text-success size-4" />,
        error: <CircleAlert aria-hidden="true" className="text-destructive size-4" />,
        info: <Info aria-hidden="true" className="text-muted-foreground size-4" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            'bg-popover text-popover-foreground shadow-overlay flex w-[var(--width)] items-start gap-2.5 rounded-lg px-3.5 py-3 text-[13px]',
          title: 'font-medium leading-snug',
          description: 'text-muted-foreground mt-0.5 leading-snug',
          icon: 'mt-px flex',
          actionButton:
            'bg-primary text-primary-foreground ml-auto h-7 shrink-0 rounded-md px-2.5 text-xs font-medium',
        },
      }}
    />
  );
}

export { toast };
