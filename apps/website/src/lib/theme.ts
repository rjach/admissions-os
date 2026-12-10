/**
 * The reader's choice of light or dark. It is held as data-theme on <html> and saved in this
 * browser's local storage, and nowhere else: the site sets no cookies, so the server never
 * learns the choice. Until one is made the page follows the device. This is the only file on
 * the website that may touch browser storage (.claude/hooks/check-edit.py). The CSS side is
 * the two dark blocks in globals.css and home.css.
 */

export const THEME_STORAGE_KEY = 'aos-theme';

export type Theme = 'light' | 'dark';

/** The part of browser storage the theme uses. Passed in, so tests can hand over a stand-in. */
export interface ThemeStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The colour of the browser's own bar for each theme. */
export const THEME_COLORS: Record<Theme, string> = { light: '#ffffff', dark: '#0c0d0f' };

const DARK_QUERY = '(prefers-color-scheme: dark)';
const THEME_CHANGE_EVENT = 'aos:theme-change';

/**
 * @param value - anything read from storage or the page
 * @returns whether it names a theme
 */
export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}

/**
 * Puts a saved choice on the page. It is used twice: as source text in the page head, where it
 * runs before the first paint, and as an ordinary function in tests. So it must stand alone:
 * no imports and no names from this file.
 *
 * @param store - where the choice is saved
 * @param root - the element that carries data-theme
 * @param key - the storage key
 */
export function applySavedTheme(
  store: Pick<ThemeStore, 'getItem'>,
  root: { dataset: DOMStringMap },
  key: string,
): void {
  const saved = store.getItem(key);
  if (saved === 'light' || saved === 'dark') root.dataset.theme = saved;
}

/**
 * The script for the page head. Running before the first paint means a saved choice never
 * flashes the other theme. Reading storage throws where it is blocked; the page then simply
 * follows the device.
 */
export const THEME_INIT_SCRIPT = `try{(${applySavedTheme.toString()})(localStorage,document.documentElement,${JSON.stringify(THEME_STORAGE_KEY)})}catch(e){}`;

function browserStore(): ThemeStore | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function chosenTheme(): Theme | null {
  const chosen = document.documentElement.dataset.theme;
  return isTheme(chosen) ? chosen : null;
}

function applyChoice(theme: Theme | null): void {
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}

/**
 * @returns the theme on screen now: the reader's choice, or else the device's setting
 */
export function currentTheme(): Theme {
  return chosenTheme() ?? (window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light');
}

/**
 * Applies a choice to this page and saves it in this browser.
 *
 * @param theme - the theme the reader picked
 * @param store - where to save it; null where storage is blocked
 */
export function chooseTheme(theme: Theme, store: ThemeStore | null = browserStore()): void {
  applyChoice(theme);
  try {
    store?.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage is full or refused the write. The choice still holds for this visit.
  }
  window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
}

/**
 * Calls back whenever the theme on screen may have changed: the reader used the switch, the
 * device changed its setting, or another tab saved a choice, which this page then follows.
 *
 * @param onChange - called after each change
 * @returns a function that stops listening
 */
export function subscribeToTheme(onChange: () => void): () => void {
  const deviceSetting = window.matchMedia(DARK_QUERY);
  const onOtherTab = (event: StorageEvent) => {
    // A null key means the whole storage was cleared.
    if (event.key !== null && event.key !== THEME_STORAGE_KEY) return;
    applyChoice(isTheme(event.newValue) ? event.newValue : null);
    onChange();
  };
  deviceSetting.addEventListener('change', onChange);
  window.addEventListener('storage', onOtherTab);
  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  return () => {
    deviceSetting.removeEventListener('change', onChange);
    window.removeEventListener('storage', onOtherTab);
    window.removeEventListener(THEME_CHANGE_EVENT, onChange);
  };
}

/**
 * Paints the browser's own bar to match a chosen theme. The page ships one colour for each
 * device setting; a choice overrides both, and with no choice each keeps its own.
 */
export function syncBrowserBarColor(): void {
  const chosen = chosenTheme();
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const ofDevice: Theme = meta.media.includes('dark') ? 'dark' : 'light';
    const wanted = THEME_COLORS[chosen ?? ofDevice];
    // Written only when wrong, so the watcher below is not woken by its own correction.
    if (meta.content !== wanted) meta.content = wanted;
  }
}

/**
 * Keeps the browser's own bar matched to the theme on screen. Every page the reader moves to
 * brings the shipped bar colours back, some time after the move, so they are corrected whenever
 * the document head changes.
 *
 * @returns a function that stops watching
 */
export function watchBrowserBarColor(): () => void {
  syncBrowserBarColor();
  const observer = new MutationObserver(syncBrowserBarColor);
  observer.observe(document.head, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['content'],
  });
  return () => {
    observer.disconnect();
  };
}
