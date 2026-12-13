import { INSTALL_PROMPT_DISMISSALS, type InstallPromptDismissals } from '../preferences/options';

/** Chrome's install event. Not in the DOM types: only Chromium browsers send it. */
export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** What this phone can do: the browser's own install dialog, or steps for the Share menu on an iPhone. */
export type InstallWay = 'prompt' | 'share-menu';

export interface Device {
  /** A touch screen narrower than a tablet. The card is for phones only. */
  phone: boolean;
  /** Already opened from the home screen. */
  standalone: boolean;
  /** An iPhone, where Safari has no install event and the Share menu does it. */
  iphone: boolean;
}

const PHONE_QUERY = '(pointer: coarse) and (max-width: 767px)';
const STANDALONE_QUERY = '(display-mode: standalone)';
const IPHONE_AGENT = /iPhone|iPod/;
const WORKER_PATH = '/sw.js';
export const LAST_DISMISSAL: InstallPromptDismissals =
  INSTALL_PROMPT_DISMISSALS[INSTALL_PROMPT_DISMISSALS.length - 1] ?? 0;

function matches(query: string): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
}

/** Reads the phone, standalone and iPhone facts from the browser. */
export function readDevice(): Device {
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return {
    phone: matches(PHONE_QUERY),
    standalone: iosStandalone || matches(STANDALONE_QUERY),
    iphone: IPHONE_AGENT.test(navigator.userAgent),
  };
}

/**
 * Whether to offer the card, and which kind.
 *
 * @param device - The phone's facts from `readDevice`
 * @param promptReady - Whether the browser sent its install event
 * @param dismissals - How many times the card was closed on this device
 * @returns The way to install, or null when the card should not show
 */
export function installWay(
  device: Device,
  promptReady: boolean,
  dismissals: InstallPromptDismissals,
): InstallWay | null {
  if (!device.phone || device.standalone || dismissals >= LAST_DISMISSAL) return null;
  if (promptReady) return 'prompt';
  return device.iphone ? 'share-menu' : null;
}

type Listener = () => void;

/**
 * Holds the browser's install event. Chrome sends it once, soon after the page loads and often
 * before anyone has signed in, so it is caught at start-up and kept until the card asks for it.
 */
function createInstallEvents() {
  let pending: BeforeInstallPromptEvent | null = null;
  let installed = false;
  const listeners = new Set<Listener>();
  const notify = () => {
    for (const listener of listeners) listener();
  };

  window.addEventListener('beforeinstallprompt', (event) => {
    // Keeps Chrome's own mini bar away; the card offers the same dialog when the time is right.
    event.preventDefault();
    pending = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    pending = null;
    installed = true;
    notify();
  });

  return {
    pending: () => pending,
    installed: () => installed,
    /** Chrome's event works once: after the dialog it is gone. */
    take: () => {
      const event = pending;
      pending = null;
      notify();
      return event;
    },
    subscribe: (listener: Listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type InstallEvents = ReturnType<typeof createInstallEvents>;

let sharedEvents: InstallEvents | undefined;

/** The one holder for this page. Created by `startInstallableApp`, or on first use. */
export function installEvents(): InstallEvents {
  sharedEvents ??= createInstallEvents();
  return sharedEvents;
}

/**
 * Call once from main.tsx. Starts listening for the install event and registers the service
 * worker that the `installableApp` Vite plugin serves. The dev server serves it too: it only
 * handles page loads and /assets/, so it does not get in the way of hot reload.
 */
export function startInstallableApp(): void {
  installEvents();
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    // Without the worker the app still works, only not offline; a failure is not worth an error.
    navigator.serviceWorker.register(WORKER_PATH).catch(() => undefined);
  });
}
