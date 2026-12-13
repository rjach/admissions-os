import { Share } from 'lucide-react';
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { LogoMark } from '../brand/logo';
import { Button } from '../components/button';
import { cn } from '../lib/cn';
import { INSTALL_PROMPT_DISMISSALS, type InstallPromptDismissals } from '../preferences/options';
import { usePreferences } from '../preferences/store';
import { installEvents, installWay, LAST_DISMISSAL, readDevice, type Device } from './installable';

/** Long enough that the page the person came for is on screen first. */
const SHOW_AFTER_MS = 3000;

/** Each app gives the words, so the portal can translate them. */
export interface InstallPromptText {
  title: string;
  description: string;
  /** Shown on an iPhone, beside the Share icon. */
  shareSteps: string;
  install: string;
  installing: string;
  notNow: string;
}

function nextDismissal(current: InstallPromptDismissals): InstallPromptDismissals {
  return INSTALL_PROMPT_DISMISSALS.find((value) => value > current) ?? LAST_DISMISSAL;
}

/**
 * A card on a phone that offers to add the app to the home screen (founder, 13 December 2026).
 * It shows a few seconds after a signed-in page opens, on each visit until it has been closed
 * three times, and never once the app is installed or opened from the home screen. On Android
 * it opens the browser's own install dialog; on an iPhone it says where to find it in Share.
 *
 * @param text - The card's words
 * @param className - Where the strip that holds it sits; it defaults to the bottom edge
 * @param device - The phone's facts, for tests; read from the browser otherwise
 * @param delayMs - The wait before it shows
 */
export function InstallPrompt({
  text,
  className,
  device,
  delayMs = SHOW_AFTER_MS,
}: {
  text: InstallPromptText;
  className?: string;
  device?: Device;
  delayMs?: number;
}) {
  const events = installEvents();
  const pending = useSyncExternalStore(events.subscribe, events.pending, () => null);
  const installed = useSyncExternalStore(events.subscribe, events.installed, () => false);
  const { preferences, set } = usePreferences();
  const [facts] = useState(() => device ?? readDevice());
  const [due, setDue] = useState(delayMs === 0);
  const [closed, setClosed] = useState(false);
  const [installing, setInstalling] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (due) return;
    const timer = window.setTimeout(() => setDue(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [due, delayMs]);

  const way = installed
    ? null
    : installWay(facts, pending !== null, preferences.installPromptDismissals);
  if (!way || !due || closed) return null;

  function dismiss() {
    setClosed(true);
    set({ installPromptDismissals: nextDismissal(preferences.installPromptDismissals) });
  }

  async function install() {
    const event = events.take();
    if (!event) return;
    setInstalling(true);
    const outcome = await event
      .prompt()
      .then(() => event.userChoice)
      .then((choice) => choice.outcome)
      // The browser may refuse to show its dialog; the card then counts as closed.
      .catch(() => 'dismissed' as const);
    setInstalling(false);
    if (outcome === 'dismissed') {
      dismiss();
      return;
    }
    setClosed(true);
    set({ installPromptDismissals: LAST_DISMISSAL });
  }

  return (
    <section
      aria-labelledby={titleId}
      // A strip along the bottom that lets taps through around the card. Its padding keeps the
      // card clear of the iPhone's home indicator.
      className={cn(
        'pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] print:hidden',
        className,
      )}
    >
      <div
        // Rises like a bottom sheet, or fades in when motion is reduced (motion-dialog in theme.css).
        data-state="open"
        className="bg-card shadow-raised motion-dialog pointer-events-auto grid gap-3 rounded-lg border p-4"
      >
        <div className="flex items-start gap-3">
          <LogoMark className="size-10" />
          <div className="grid min-w-0 gap-1">
            <h2 id={titleId} className="text-[14px] font-semibold">
              {text.title}
            </h2>
            <p className="text-muted-foreground text-[13px]">{text.description}</p>
          </div>
        </div>
        {way === 'share-menu' ? (
          <p className="bg-muted flex items-center gap-2 rounded-md px-3 py-2 text-[13px]">
            <Share aria-hidden="true" className="text-primary-ink size-4 shrink-0" />
            {text.shareSteps}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={dismiss} disabled={installing}>
            {text.notNow}
          </Button>
          {way === 'prompt' ? (
            <Button size="sm" pending={installing} onClick={() => void install()}>
              {installing ? text.installing : text.install}
            </Button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
