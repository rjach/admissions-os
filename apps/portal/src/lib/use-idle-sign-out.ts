import { useEffect, useEffectEvent } from 'react';

/** The API ends a portal session after 30 minutes without a request (docs/08-security-soc2.md). */
export const IDLE_LIMIT_MS = 30 * 60 * 1000;
const CHECK_EVERY_MS = 60 * 1000;
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'scroll'] as const;

/**
 * Leaves the portal after a time without touch, typing or scrolling, so a
 * phone put down and shared does not keep a student's details on screen. The
 * API ends the session on its own; this clears the screen to match. Checks on
 * a timer and whenever the page becomes visible again, because phones pause
 * timers in background tabs.
 *
 * @param onIdle - What to do once the limit has passed
 * @param limitMs - The limit; tests shorten it
 */
export function useIdleSignOut(onIdle: () => void, limitMs: number = IDLE_LIMIT_MS): void {
  const fireIdle = useEffectEvent(onIdle);

  useEffect(() => {
    let lastActivity = Date.now();
    let done = false;
    const touch = () => {
      lastActivity = Date.now();
    };
    const check = () => {
      if (done || Date.now() - lastActivity < limitMs) return;
      done = true;
      fireIdle();
    };
    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, touch, { passive: true });
    document.addEventListener('visibilitychange', check);
    const timer = setInterval(check, Math.min(CHECK_EVERY_MS, limitMs));
    return () => {
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, touch);
      document.removeEventListener('visibilitychange', check);
      clearInterval(timer);
    };
  }, [limitMs]);
}
