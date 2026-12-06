/**
 * What jsdom lacks and the Radix and cmdk primitives call: pointer capture,
 * scrolling an option into view, resize observation and media queries.
 * Imported by each app's test setup.
 */
const doNothing = () => undefined;

class NoResizeObserver {
  observe = doNothing;
  unobserve = doNothing;
  disconnect = doNothing;
}

function noMediaQuery(query: string): MediaQueryList {
  return {
    matches: false,
    media: query,
    onchange: null,
    addEventListener: doNothing,
    removeEventListener: doNothing,
    // The MediaQueryList type still lists the old listener methods, so the stub must too.
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    addListener: doNothing,
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    removeListener: doNothing,
    dispatchEvent: () => false,
  };
}

/** Adds each missing browser API once. Safe to call when some already exist. */
export function fillJsdomGaps(): void {
  const element = window.HTMLElement.prototype as Partial<HTMLElement>;
  element.hasPointerCapture ??= () => false;
  element.setPointerCapture ??= doNothing;
  element.releasePointerCapture ??= doNothing;
  element.scrollIntoView ??= doNothing;
  const browser = window as Partial<Window & typeof globalThis>;
  browser.ResizeObserver ??= NoResizeObserver;
  browser.matchMedia ??= noMediaQuery;
}
