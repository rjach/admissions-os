import { Dialog as DialogPrimitive } from 'radix-ui';
import { Keyboard, Monitor, Moon, PanelLeft, Palette, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '../components/combobox';
import { Kbd } from '../components/display';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../components/overlays';
import { modifierKeyLabel } from '../lib/platform';
import { usePreferences } from '../preferences/store';
import { useShell } from './shell-context';

export interface CommandAction {
  id: string;
  label: string;
  icon: ReactNode;
  keywords?: string[];
  onSelect: () => void;
}

export interface CommandSection {
  heading: string;
  actions: readonly CommandAction[];
}

/**
 * ⌘K: go anywhere or do anything by typing a few letters. The app passes its
 * places and actions; appearance commands are always here.
 */
export function CommandMenu({ sections }: { sections: readonly CommandSection[] }) {
  const { commandOpen, setCommandOpen, toggleCollapsed, setAppearanceOpen, setShortcutsOpen } =
    useShell();
  const { set } = usePreferences();

  function run(action: () => void) {
    setCommandOpen(false);
    action();
  }

  const general: CommandSection = {
    heading: 'Preferences',
    actions: [
      {
        id: 'mode-light',
        label: 'Use light theme',
        icon: <Sun />,
        keywords: ['appearance'],
        onSelect: () => set({ mode: 'light' }),
      },
      {
        id: 'mode-dark',
        label: 'Use dark theme',
        icon: <Moon />,
        keywords: ['appearance', 'night'],
        onSelect: () => set({ mode: 'dark' }),
      },
      {
        id: 'mode-system',
        label: 'Match device theme',
        icon: <Monitor />,
        keywords: ['appearance', 'system'],
        onSelect: () => set({ mode: 'system' }),
      },
      {
        id: 'appearance',
        label: 'Open appearance settings',
        icon: <Palette />,
        keywords: ['font', 'accent', 'colour', 'density', 'motion'],
        onSelect: () => setAppearanceOpen(true),
      },
      {
        id: 'sidebar',
        label: 'Collapse or expand the sidebar',
        icon: <PanelLeft />,
        onSelect: toggleCollapsed,
      },
      {
        id: 'shortcuts',
        label: 'Show keyboard shortcuts',
        icon: <Keyboard />,
        onSelect: () => setShortcutsOpen(true),
      },
    ],
  };

  return (
    <DialogPrimitive.Root open={commandOpen} onOpenChange={setCommandOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="bg-overlay motion-fade fixed inset-0 z-50" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="bg-popover text-popover-foreground shadow-overlay motion-dialog fixed top-[12vh] left-1/2 z-50 w-[calc(100%-1.5rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl outline-none"
        >
          <DialogPrimitive.Title className="sr-only">Search and commands</DialogPrimitive.Title>
          <Command
            loop
            className="[&_[cmdk-input-wrapper]]:h-12 [&_[cmdk-input-wrapper]_input]:h-12"
          >
            <CommandInput placeholder="Type a command or search" />
            <CommandList className="max-h-[min(24rem,60dvh)]">
              <CommandEmpty>No command matches. Try other words.</CommandEmpty>
              {[...sections, general].map((section) => (
                <CommandGroup key={section.heading} heading={section.heading}>
                  {section.actions.map((action) => (
                    <CommandItem
                      key={action.id}
                      value={`${section.heading} ${action.label}`}
                      keywords={action.keywords ?? []}
                      onSelect={() => run(action.onSelect)}
                    >
                      {action.icon}
                      {action.label}
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </CommandList>
            <div className="text-faint-foreground flex items-center gap-4 border-t px-3 py-2 text-[11px]">
              <span className="flex items-center gap-1">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd> move
              </span>
              <span className="flex items-center gap-1">
                <Kbd>↵</Kbd> open
              </span>
              <span className="flex items-center gap-1">
                <Kbd>esc</Kbd> close
              </span>
            </div>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** The list of keyboard shortcuts, opened with ?. */
export function ShortcutsDialog() {
  const { shortcutsOpen, setShortcutsOpen } = useShell();
  const modifier = modifierKeyLabel();
  const shortcuts: { keys: string[]; label: string }[] = [
    { keys: [modifier, 'K'], label: 'Search and commands' },
    { keys: [modifier, '\\'], label: 'Collapse or expand the sidebar' },
    { keys: ['['], label: 'Collapse or expand the sidebar' },
    { keys: ['?'], label: 'Show this list' },
    { keys: ['Esc'], label: 'Close a dialog or menu' },
  ];
  return (
    <Dialog open={shortcutsOpen} onOpenChange={setShortcutsOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
          <DialogDescription>
            Single keys work when you are not typing in a field.
          </DialogDescription>
        </DialogHeader>
        <ul className="divide-y rounded-lg border">
          {shortcuts.map((shortcut) => (
            <li
              key={shortcut.label + shortcut.keys.join()}
              className="flex items-center justify-between gap-4 px-3 py-2.5 text-[13px]"
            >
              {shortcut.label}
              <span className="flex gap-1">
                {shortcut.keys.map((key) => (
                  <Kbd key={key}>{key}</Kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
