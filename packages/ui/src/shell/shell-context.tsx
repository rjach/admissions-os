import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { isTypingTarget } from '../lib/platform';
import { usePreferences } from '../preferences/store';

interface ShellState {
  /** The desktop sidebar shows icons only. A preference, so it survives a reload. */
  collapsed: boolean;
  toggleCollapsed: () => void;
  /** The phone sidebar is open as a sheet. */
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  appearanceOpen: boolean;
  setAppearanceOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
}

const ShellContext = createContext<ShellState | null>(null);

/** Inside the phone sheet every item shows its label, whatever the desktop preference. */
const InSheetContext = createContext(false);

export function useShell(): ShellState {
  const shell = useContext(ShellContext);
  if (!shell) throw new Error('useShell needs a ShellProvider above it');
  return shell;
}

/** Whether sidebar items should hide their labels here. */
export function useSidebarCollapsed(): boolean {
  const inSheet = useContext(InSheetContext);
  const shell = useShell();
  return shell.collapsed && !inSheet;
}

export function InSheet({ children }: { children: ReactNode }) {
  return <InSheetContext.Provider value>{children}</InSheetContext.Provider>;
}

/**
 * Holds the frame's open and closed parts and its keyboard shortcuts:
 * ⌘K or Ctrl+K for the command menu, ⌘\ or [ for the sidebar, ? for the list
 * of shortcuts. Single-key shortcuts never fire while typing in a field.
 */
export function ShellProvider({ children }: { children: ReactNode }) {
  const { preferences, set } = usePreferences();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const collapsed = preferences.sidebar === 'collapsed';

  function toggleCollapsed() {
    set({ sidebar: collapsed ? 'expanded' : 'collapsed' });
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const modifier = event.metaKey || event.ctrlKey;
      if (modifier && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen((open) => !open);
        return;
      }
      if (modifier && event.key === '\\') {
        event.preventDefault();
        set({ sidebar: preferences.sidebar === 'collapsed' ? 'expanded' : 'collapsed' });
        return;
      }
      if (modifier || event.altKey || isTypingTarget(event.target)) return;
      if (document.querySelector('[role="dialog"],[role="alertdialog"]')) return;
      if (event.key === '[') {
        set({ sidebar: preferences.sidebar === 'collapsed' ? 'expanded' : 'collapsed' });
      } else if (event.key === '?') {
        setShortcutsOpen(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [preferences.sidebar, set]);

  return (
    <ShellContext.Provider
      value={{
        collapsed,
        toggleCollapsed,
        mobileOpen,
        setMobileOpen,
        commandOpen,
        setCommandOpen,
        appearanceOpen,
        setAppearanceOpen,
        shortcutsOpen,
        setShortcutsOpen,
      }}
    >
      {children}
    </ShellContext.Provider>
  );
}
