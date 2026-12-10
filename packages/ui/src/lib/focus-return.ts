/*
  Where focus goes after a confirmed action removes or disables the button
  that opened the dialog: Suspend becomes Restore, Approve becomes End access,
  a withdrawn request loses its Withdraw button, Request an export is
  disabled while the export is prepared. The browser drops focus to the top
  of the page when the focused element leaves the document or is disabled, and a
  keyboard or screen reader user loses their place. Lists often change only
  after their query is read again, after the dialog has closed, so the
  opener is watched for a short while rather than checked once.
*/

/** Long enough for a list to be read again on a slow connection; short enough to never surprise. */
const WATCH_MS = 15_000;
const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
/** Where the search for a replacement stops: the area the opener belonged to. */
const BOUNDARY = 'section, article, main, [role="dialog"], [role="alertdialog"], [role="region"]';
const HEADING = 'h1, h2, h3';

function ancestorsOf(element: HTMLElement): HTMLElement[] {
  const ancestors: HTMLElement[] = [];
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    ancestors.push(parent);
    if (parent.matches(BOUNDARY)) break;
  }
  return ancestors;
}

/** The nearest element still on the page that can take focus, inside the opener's area. */
function replacementFor(ancestors: readonly HTMLElement[]): HTMLElement | null {
  for (const ancestor of ancestors) {
    if (!ancestor.isConnected) continue;
    const focusable = ancestor.querySelector<HTMLElement>(FOCUSABLE);
    if (focusable) return focusable;
    if (!ancestor.matches(BOUNDARY)) continue;
    const heading = ancestor.querySelector<HTMLElement>(HEADING);
    if (!heading) return null;
    // A heading is not focusable by default; -1 keeps it out of the tab order.
    if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
    return heading;
  }
  return null;
}

/** Whether the opener can still take focus: on the page and not disabled. */
function canTakeFocus(opener: HTMLElement): boolean {
  return opener.isConnected && !opener.matches(':disabled');
}

/** Whether the person has moved focus somewhere of their own choosing since. */
function focusMovedOn(opener: HTMLElement): boolean {
  const active = document.activeElement;
  return active !== null && active !== document.body && active !== opener;
}

/** The element that opened a dialog, with its place on the page at that moment. */
export interface FocusOrigin {
  opener: HTMLElement;
  /** Taken when the dialog opens: a removed element no longer knows its parents. */
  ancestors: readonly HTMLElement[];
}

/**
 * Notes where focus is as a dialog opens.
 *
 * @returns The origin, or null when nothing on the page had focus
 */
export function focusOriginNow(): FocusOrigin | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  return { opener: active, ancestors: ancestorsOf(active) };
}

/**
 * Keeps focus near the opener of a dialog that has just closed. If the opener
 * is gone or disabled now, or leaves the page or is disabled within the next
 * few seconds while nothing else has focus, focus moves to the nearest control
 * in its area, or to the area's heading.
 *
 * @param origin - Where focus was when the dialog opened
 */
export function returnFocusNear({ opener, ancestors }: FocusOrigin): void {
  if (!canTakeFocus(opener)) {
    replacementFor(ancestors)?.focus();
    return;
  }
  opener.focus();
  const observer = new MutationObserver(() => {
    if (canTakeFocus(opener)) return;
    stop();
    if (!focusMovedOn(opener)) replacementFor(ancestors)?.focus();
  });
  const timer = setTimeout(stop, WATCH_MS);
  function stop() {
    observer.disconnect();
    clearTimeout(timer);
  }
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled'],
  });
}
