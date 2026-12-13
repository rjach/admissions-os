import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_PREFERENCES,
  parsePreferences,
  PREFERENCES_STORAGE_KEY,
  rootAttributes,
  type Preferences,
} from './options';
import bootScript from '../../vite/appearance-boot.js?raw';

const CHOSEN: Preferences = {
  mode: 'dark',
  theme: 'teal',
  font: 'geist',
  density: 'compact',
  radius: 'round',
  textSize: 'large',
  sidebar: 'collapsed',
  motion: 'off',
  installPromptDismissals: 2,
};

describe('parsePreferences', () => {
  it.each([
    ['nothing stored', null],
    ['text that is not JSON', '{not json'],
    ['a value that is not an object', '"dark"'],
  ])('gives the defaults for %s', (_case, raw) => {
    expect(parsePreferences(raw)).toEqual(DEFAULT_PREFERENCES);
  });

  it('keeps every valid choice', () => {
    expect(parsePreferences(JSON.stringify(CHOSEN))).toEqual(CHOSEN);
  });

  it('replaces only the fields that are unknown', () => {
    const stored = JSON.stringify({ ...CHOSEN, theme: 'neon', font: 42 });
    expect(parsePreferences(stored)).toEqual({ ...CHOSEN, theme: 'indigo', font: 'inter' });
  });
});

describe('rootAttributes', () => {
  it('resolves system mode and motion from the device', () => {
    const attributes = rootAttributes(DEFAULT_PREFERENCES, true, true);
    expect(attributes['data-mode']).toBe('dark');
    expect(attributes['data-motion']).toBe('reduced');
  });

  it('lets a chosen mode win over the device', () => {
    expect(
      rootAttributes({ ...DEFAULT_PREFERENCES, mode: 'light' }, true, false)['data-mode'],
    ).toBe('light');
  });
});

describe('the boot script', () => {
  afterEach(() => {
    window.localStorage.clear();
    for (const name of document.documentElement.getAttributeNames()) {
      document.documentElement.removeAttribute(name);
    }
  });

  function runBoot(): Record<string, string> {
    // The point of this test is to run the shipped boot script as the browser would.
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
    new Function(bootScript)();
    const root = document.documentElement;
    return Object.fromEntries(
      root.getAttributeNames().map((name) => [name, root.getAttribute(name) ?? '']),
    );
  }

  it.each([
    ['nothing stored', null],
    ['every field chosen', JSON.stringify(CHOSEN)],
    ['some fields unknown', JSON.stringify({ ...CHOSEN, theme: 'neon', density: null })],
    ['broken JSON', '{'],
  ])('sets the same attributes as the app with %s', (_case, stored) => {
    if (stored !== null) window.localStorage.setItem(PREFERENCES_STORAGE_KEY, stored);
    expect(runBoot()).toEqual(rootAttributes(parsePreferences(stored), false, false));
  });
});
