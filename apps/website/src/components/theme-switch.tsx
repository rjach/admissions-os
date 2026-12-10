'use client';

import { useEffect, useSyncExternalStore } from 'react';
import {
  type Theme,
  chooseTheme,
  currentTheme,
  subscribeToTheme,
  watchBrowserBarColor,
} from '@/lib/theme';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

// Drawn by hand like the rest of the pen marks: the circle does not quite close evenly and
// the rays are not the same length.
const SUN_CORE =
  'M12.2 7.9c2.4.1 4.1 1.9 4 4.2-.1 2.3-1.9 4-4.3 3.9-2.3-.1-4-1.9-3.9-4.2.1-2.2 1.9-3.9 4.2-3.9z';
const SUN_RAYS =
  'M12 2.5v2.4M12.1 19.2v2.3M2.6 12.1h2.3M19.1 11.9h2.4M5.2 5.3l1.7 1.7M17.2 17.1l1.6 1.7M18.8 5.1l-1.7 1.8M6.9 17.2l-1.8 1.7';
const MOON =
  'M9.3 4.1c-3.2 1.1-5.4 4.2-5.2 7.8.3 4.4 4 7.8 8.4 7.7 3.3-.1 6.1-2.1 7.4-5-1.2.5-2.5.7-3.9.5-3.8-.5-6.6-3.8-6.6-7.6 0-1.2.2-2.4-.1-3.4z';
const MOON_STAR = 'M17.4 4.3v3.8M15.5 6.3h3.9';

function Sun({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d={SUN_CORE} />
      <path d={SUN_RAYS} />
    </svg>
  );
}

function Moon({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path d={MOON} />
      <path d={MOON_STAR} />
    </svg>
  );
}

// The server cannot know the choice. The knob's position comes from CSS, which is right from
// the first paint; only the announced state waits for the browser.
function themeOnServer(): Theme {
  return 'light';
}

function switchTheme() {
  const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark';
  const canFade =
    'startViewTransition' in document && !window.matchMedia(REDUCED_MOTION_QUERY).matches;
  if (!canFade) {
    chooseTheme(next);
    return;
  }
  // The page cross-fades, like a lamp being turned down, instead of snapping.
  document.startViewTransition(() => {
    chooseTheme(next);
  });
}

/**
 * The light and dark switch in the header: a rocker with a sun on one side and a moon on the
 * other. Its look follows the theme through CSS, so it is right before any script runs.
 */
export function ThemeSwitch() {
  const theme = useSyncExternalStore(subscribeToTheme, currentTheme, themeOnServer);

  useEffect(() => watchBrowserBarColor(), [theme]);

  return (
    <button
      type="button"
      role="switch"
      className="theme-switch"
      aria-checked={theme === 'dark'}
      aria-label="Dark theme"
      onClick={switchTheme}
    >
      <span className="theme-switch-track">
        <Sun className="theme-switch-mark theme-switch-mark-day" />
        <Moon className="theme-switch-mark theme-switch-mark-night" />
        <span className="theme-switch-knob">
          <Sun className="theme-switch-face theme-switch-face-day" />
          <Moon className="theme-switch-face theme-switch-face-night" />
        </span>
      </span>
    </button>
  );
}
