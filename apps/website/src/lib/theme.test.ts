import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_COLORS,
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
  type ThemeStore,
  applySavedTheme,
  chooseTheme,
  currentTheme,
  isTheme,
  subscribeToTheme,
  syncBrowserBarColor,
} from './theme';

/** A stand-in for browser storage that remembers what was saved. */
function storeHolding(saved: Record<string, string> = {}): ThemeStore & { saved: typeof saved } {
  return {
    saved,
    getItem: (key) => saved[key] ?? null,
    setItem: (key, value) => {
      saved[key] = value;
    },
  };
}

function otherTabSaved(key: string | null, newValue: string | null): Event {
  return Object.assign(new Event('storage'), { key, newValue });
}

interface BarColorMeta {
  media: string;
  content: string;
}

/** A page with a device setting, an optional choice already on <html>, and the two bar colours. */
function page({ deviceIsDark = false, chosen }: { deviceIsDark?: boolean; chosen?: string } = {}) {
  const dataset: Record<string, string> = chosen === undefined ? {} : { theme: chosen };
  const metas: BarColorMeta[] = [
    { media: '(prefers-color-scheme: light)', content: THEME_COLORS.light },
    { media: '(prefers-color-scheme: dark)', content: THEME_COLORS.dark },
  ];
  const deviceSetting = Object.assign(new EventTarget(), { matches: deviceIsDark });
  vi.stubGlobal('document', { documentElement: { dataset }, querySelectorAll: () => metas });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { matchMedia: () => deviceSetting }));
  return { dataset, metas, deviceSetting };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isTheme', () => {
  it.each(['light', 'dark'])('accepts %s', (value) => {
    expect(isTheme(value)).toBe(true);
  });

  it.each(['', 'sepia', 'DARK', undefined, null, 1])('refuses %j', (value) => {
    expect(isTheme(value)).toBe(false);
  });
});

describe('currentTheme', () => {
  it.each([
    { deviceIsDark: false, expected: 'light' },
    { deviceIsDark: true, expected: 'dark' },
  ])(
    'follows the device when the reader has not chosen: $expected',
    ({ deviceIsDark, expected }) => {
      page({ deviceIsDark });
      expect(currentTheme()).toBe(expected);
    },
  );

  it('puts the reader’s choice above the device setting', () => {
    page({ deviceIsDark: true, chosen: 'light' });
    expect(currentTheme()).toBe('light');
  });

  it('follows the device when the page carries a theme it does not know', () => {
    page({ deviceIsDark: true, chosen: 'sepia' });
    expect(currentTheme()).toBe('dark');
  });
});

describe('applySavedTheme', () => {
  it.each(['light', 'dark'])('puts a saved %s choice on the page', (saved) => {
    const root = { dataset: {} as DOMStringMap };
    applySavedTheme(storeHolding({ [THEME_STORAGE_KEY]: saved }), root, THEME_STORAGE_KEY);
    expect(root.dataset.theme).toBe(saved);
  });

  it.each<{ name: string; saved: Record<string, string> }>([
    { name: 'nothing is saved', saved: {} },
    { name: 'the saved value is not a theme', saved: { [THEME_STORAGE_KEY]: 'sepia' } },
  ])('leaves the page following the device when $name', ({ saved }) => {
    const root = { dataset: {} as DOMStringMap };
    applySavedTheme(storeHolding(saved), root, THEME_STORAGE_KEY);
    expect(root.dataset.theme).toBeUndefined();
  });

  it('stands alone as source text, so it can run in the page head before anything else', () => {
    expect(THEME_INIT_SCRIPT).toContain(JSON.stringify(THEME_STORAGE_KEY));
    expect(THEME_INIT_SCRIPT).not.toMatch(/import|require|isTheme/);
    expect(THEME_INIT_SCRIPT.startsWith('try{')).toBe(true);
  });
});

describe('chooseTheme', () => {
  it('applies the choice to the page and saves it', () => {
    const { dataset } = page();
    const store = storeHolding();
    chooseTheme('dark', store);
    expect(dataset.theme).toBe('dark');
    expect(currentTheme()).toBe('dark');
    expect(store.saved).toEqual({ [THEME_STORAGE_KEY]: 'dark' });
  });

  it('still applies the choice where storage is blocked', () => {
    const { dataset } = page();
    chooseTheme('dark', null);
    expect(dataset.theme).toBe('dark');
  });

  it('still applies the choice when storage refuses the write', () => {
    const { dataset } = page();
    const fullStore: ThemeStore = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota exceeded');
      },
    };
    chooseTheme('dark', fullStore);
    expect(dataset.theme).toBe('dark');
  });

  it('tells subscribers after the choice is applied', () => {
    page();
    const seen: string[] = [];
    subscribeToTheme(() => seen.push(currentTheme()));
    chooseTheme('dark', null);
    expect(seen).toEqual(['dark']);
  });
});

describe('subscribeToTheme', () => {
  it('reports a change of the device setting', () => {
    const { deviceSetting } = page();
    const onChange = vi.fn();
    subscribeToTheme(onChange);
    deviceSetting.dispatchEvent(new Event('change'));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('follows a choice saved in another tab', () => {
    const { dataset } = page();
    const onChange = vi.fn();
    subscribeToTheme(onChange);
    window.dispatchEvent(otherTabSaved(THEME_STORAGE_KEY, 'dark'));
    expect(dataset.theme).toBe('dark');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('goes back to the device when another tab clears the choice', () => {
    const { dataset } = page({ chosen: 'dark' });
    subscribeToTheme(vi.fn());
    window.dispatchEvent(otherTabSaved(null, null));
    expect(dataset.theme).toBeUndefined();
  });

  it('ignores other things saved in another tab', () => {
    const { dataset } = page({ chosen: 'dark' });
    const onChange = vi.fn();
    subscribeToTheme(onChange);
    window.dispatchEvent(otherTabSaved('something-else', 'light'));
    expect(dataset.theme).toBe('dark');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('stops reporting once unsubscribed', () => {
    const { deviceSetting } = page();
    const onChange = vi.fn();
    const unsubscribe = subscribeToTheme(onChange);
    unsubscribe();
    chooseTheme('dark', null);
    deviceSetting.dispatchEvent(new Event('change'));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('syncBrowserBarColor', () => {
  it('paints the bar with the chosen theme whatever the device setting', () => {
    const { metas } = page({ chosen: 'dark' });
    syncBrowserBarColor();
    expect(metas.map((meta) => meta.content)).toEqual([THEME_COLORS.dark, THEME_COLORS.dark]);
  });

  it('leaves a bar colour alone when it is already right', () => {
    page({ chosen: 'light' });
    const writes: string[] = [];
    const meta = {
      media: '(prefers-color-scheme: light)',
      get content() {
        return THEME_COLORS.light;
      },
      set content(value: string) {
        writes.push(value);
      },
    };
    vi.stubGlobal('document', {
      documentElement: { dataset: { theme: 'light' } },
      querySelectorAll: () => [meta],
    });
    syncBrowserBarColor();
    expect(writes).toEqual([]);
  });

  it('gives each device setting its own colour back when there is no choice', () => {
    const { metas, dataset } = page({ chosen: 'dark' });
    syncBrowserBarColor();
    delete dataset.theme;
    syncBrowserBarColor();
    expect(metas.map((meta) => meta.content)).toEqual([THEME_COLORS.light, THEME_COLORS.dark]);
  });
});
