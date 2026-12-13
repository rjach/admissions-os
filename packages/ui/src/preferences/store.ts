import { useSyncExternalStore } from 'react';
import {
  DEFAULT_PREFERENCES,
  parsePreferences,
  PREFERENCES_STORAGE_KEY,
  rootAttributes,
  type Preferences,
} from './options';

const DARK_QUERY = '(prefers-color-scheme: dark)';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

type Listener = () => void;

/**
 * Browser storage can throw (private windows, blocked site data). Appearance
 * is a convenience, so a failure means defaults, never an error.
 */
function readStored(): string | null {
  try {
    return window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStored(preferences: Preferences): void {
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Kept for this page view only.
  }
}

function matches(query: string): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
}

/** Puts the preferences on <html>, where the theme's CSS reads them. */
export function applyPreferences(preferences: Preferences, root = document.documentElement): void {
  const attributes = rootAttributes(
    preferences,
    matches(DARK_QUERY),
    matches(REDUCED_MOTION_QUERY),
  );
  for (const [name, value] of Object.entries(attributes)) root.setAttribute(name, value);
  const themeColor = document.querySelector('meta[name="theme-color"]');
  if (themeColor) {
    themeColor.setAttribute('content', getComputedStyle(root).getPropertyValue('--frame').trim());
  }
}

/**
 * Creates the store that holds the current preferences, applies them, and
 * keeps every open tab of the app in step.
 *
 * @returns get, set and subscribe, for useSyncExternalStore
 */
export function createPreferencesStore() {
  let current = parsePreferences(readStored());
  const listeners = new Set<Listener>();

  function commit(next: Preferences) {
    current = next;
    applyPreferences(current);
    for (const listener of listeners) listener();
  }

  function onStorage(event: StorageEvent) {
    if (event.key === PREFERENCES_STORAGE_KEY) commit(parsePreferences(event.newValue));
  }

  function onSystemChange() {
    applyPreferences(current);
  }

  function subscribe(listener: Listener) {
    if (listeners.size === 0) {
      window.addEventListener('storage', onStorage);
      for (const query of [DARK_QUERY, REDUCED_MOTION_QUERY]) {
        if (typeof window.matchMedia === 'function') {
          window.matchMedia(query).addEventListener('change', onSystemChange);
        }
      }
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size > 0) return;
      window.removeEventListener('storage', onStorage);
      for (const query of [DARK_QUERY, REDUCED_MOTION_QUERY]) {
        if (typeof window.matchMedia === 'function') {
          window.matchMedia(query).removeEventListener('change', onSystemChange);
        }
      }
    };
  }

  return {
    get: () => current,
    set: (change: Partial<Preferences>) => {
      const next = { ...current, ...change };
      writeStored(next);
      commit(next);
    },
    reset: () => {
      // Resetting the look does not bring back a card the person already closed.
      const next = {
        ...DEFAULT_PREFERENCES,
        installPromptDismissals: current.installPromptDismissals,
      };
      writeStored(next);
      commit(next);
    },
    subscribe,
  };
}

export type PreferencesStore = ReturnType<typeof createPreferencesStore>;

let sharedStore: PreferencesStore | undefined;

/** The one store for this page. Created on first use, not at import. */
export function preferencesStore(): PreferencesStore {
  sharedStore ??= createPreferencesStore();
  return sharedStore;
}

/**
 * The person's appearance preferences and a way to change them.
 *
 * @returns The current preferences, `set` to change some, and `reset`
 */
export function usePreferences() {
  const store = preferencesStore();
  const preferences = useSyncExternalStore(store.subscribe, store.get, () => DEFAULT_PREFERENCES);
  return { preferences, set: store.set, reset: store.reset };
}
