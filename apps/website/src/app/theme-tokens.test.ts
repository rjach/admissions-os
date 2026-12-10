import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const DEVICE_DARK = ":root:not([data-theme='light']) {";
const CHOSEN_DARK = ":root[data-theme='dark'] {";

function stylesheet(name: string): string {
  return readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');
}

function declarationsOf(css: string, selector: string): string[] {
  const start = css.indexOf(selector);
  if (start === -1) throw new Error(`No block opens with "${selector}"`);
  const bodyStart = start + selector.length;
  return css
    .slice(bodyStart, css.indexOf('}', bodyStart))
    .split(';')
    .map((declaration) => declaration.replace(/\s+/g, ' ').trim())
    .filter((declaration) => declaration !== '');
}

describe('dark theme tokens', () => {
  it.each(['globals.css', 'home.css'])(
    '%s gives a chosen dark theme the same values as the device dark theme',
    (name) => {
      const css = stylesheet(name);
      const chosen = declarationsOf(css, CHOSEN_DARK);
      expect(chosen.length).toBeGreaterThan(0);
      expect(chosen).toEqual(declarationsOf(css, DEVICE_DARK));
    },
  );

  it('keeps the device dark theme away from a reader who chose light', () => {
    for (const name of ['globals.css', 'home.css']) {
      const css = stylesheet(name);
      const deviceDarkRules = css.split('@media (prefers-color-scheme: dark) {').slice(1);
      expect(deviceDarkRules.length).toBeGreaterThan(0);
      for (const rule of deviceDarkRules) {
        expect(rule.trimStart().startsWith(DEVICE_DARK)).toBe(true);
      }
    }
  });
});
