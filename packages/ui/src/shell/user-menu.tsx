import { ChevronsUpDown, Keyboard, LogOut, Monitor, Moon, Palette, Sun } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { ConfirmDialog } from '../components/confirm-dialog';
import { Avatar } from '../components/display';
import { FormMessage } from '../components/field';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../components/overlays';
import { cn } from '../lib/cn';
import { MODES, type Mode } from '../preferences/options';
import { usePreferences } from '../preferences/store';
import { useShell, useSidebarCollapsed } from './shell-context';
import { sidebarItemClass } from './sidebar';

export const MODE_LABELS: Record<Mode, string> = {
  system: 'Match device',
  light: 'Light',
  dark: 'Dark',
};

export const MODE_ICONS: Record<Mode, ReactNode> = {
  system: <Monitor aria-hidden="true" />,
  light: <Sun aria-hidden="true" />,
  dark: <Moon aria-hidden="true" />,
};

/**
 * Asks before signing out, because signing back in takes a password and a
 * two-factor code. While it runs, the dialog cannot be dismissed.
 */
export function SignOutDialog({
  open,
  onOpenChange,
  onSignOut,
  pending,
  failed,
  where,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSignOut: () => void;
  pending: boolean;
  failed: boolean;
  /** Where they are signed in, such as an organisation name. */
  where: string;
}) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      icon={<LogOut />}
      title="Sign out?"
      description={`You will leave ${where} on this device. To come back you need your password and a two-factor code.`}
      confirmLabel="Sign out"
      pendingLabel="Signing out"
      pending={pending}
      onConfirm={onSignOut}
    >
      {failed ? (
        <FormMessage>Could not sign out. Check your connection and try again.</FormMessage>
      ) : null}
    </ConfirmDialog>
  );
}

/**
 * The person at the foot of the sidebar: who is signed in, appearance, the
 * shortcut list, and sign-out behind a confirmation.
 */
export function UserMenu({
  name,
  detail,
  where,
  onSignOut,
  signOutPending,
  signOutFailed,
  items,
}: {
  name: string;
  /** A second line: an email or a role. */
  detail: string;
  where: string;
  onSignOut: () => void;
  signOutPending: boolean;
  signOutFailed: boolean;
  /** Extra menu items for this app, above appearance. */
  items?: ReactNode;
}) {
  const collapsed = useSidebarCollapsed();
  const { setAppearanceOpen, setShortcutsOpen } = useShell();
  const { preferences, set } = usePreferences();
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Account menu for ${name}`}
          className={cn(
            sidebarItemClass,
            'h-11 gap-2.5 px-1.5 data-[state=open]:bg-sidebar-active',
          )}
        >
          <Avatar name={name} size="md" />
          <span
            className={cn('grid min-w-0 flex-1 text-left leading-tight', collapsed && 'sr-only')}
          >
            <span className="text-foreground truncate text-[13px] font-medium">{name}</span>
            <span className="text-faint-foreground truncate text-xs font-normal">{detail}</span>
          </span>
          {collapsed ? null : <ChevronsUpDown aria-hidden="true" className="size-3.5!" />}
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-60">
          <DropdownMenuLabel className="grid gap-0.5 pb-2">
            <span className="text-foreground truncate text-[13px]">{name}</span>
            <span className="truncate font-normal">{detail}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {items}
          <DropdownMenuItem onSelect={() => setAppearanceOpen(true)}>
            <Palette aria-hidden="true" />
            Appearance
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              {MODE_ICONS[preferences.mode]}
              Theme
              <span className="text-faint-foreground ml-auto text-xs">
                {MODE_LABELS[preferences.mode]}
              </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup
                value={preferences.mode}
                onValueChange={(mode) => {
                  const chosen = MODES.find((each) => each === mode);
                  if (chosen) set({ mode: chosen });
                }}
              >
                {MODES.map((mode) => (
                  <DropdownMenuRadioItem key={mode} value={mode}>
                    {MODE_ICONS[mode]}
                    {MODE_LABELS[mode]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem onSelect={() => setShortcutsOpen(true)} shortcut="?">
            <Keyboard aria-hidden="true" />
            Keyboard shortcuts
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem tone="destructive" onSelect={() => setConfirmOpen(true)}>
            <LogOut aria-hidden="true" />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <SignOutDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        onSignOut={onSignOut}
        pending={signOutPending}
        failed={signOutFailed}
        where={where}
      />
    </>
  );
}
