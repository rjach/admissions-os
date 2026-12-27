/**
 * Appearance preferences: what a person may choose, and the default for each.
 * Kept per device, because a phone and a desk screen often want different
 * choices. Not personal data: nothing here says who the person is.
 */

export const PREFERENCES_STORAGE_KEY = 'aos.appearance.v1';

export const MODES = ['system', 'light', 'dark'] as const;
export const THEMES = ['indigo', 'blue', 'teal', 'violet', 'amber', 'rose', 'graphite'] as const;
export const FONTS = ['inter', 'geist', 'plex', 'manrope', 'system'] as const;
export const DENSITIES = ['comfortable', 'compact'] as const;
export const RADII = ['sharp', 'default', 'round'] as const;
export const TEXT_SIZES = ['small', 'default', 'large'] as const;
export const SIDEBAR_STATES = ['expanded', 'collapsed'] as const;
export const MOTIONS = ['system', 'full', 'reduced', 'off'] as const;
/**
 * How many times this device has closed the "add to home screen" card. At the last value it
 * is not shown again. Kept here because it is a per-device choice about the interface, like
 * the rest, and says nothing about the person (founder, 13 December 2026).
 */
export const INSTALL_PROMPT_DISMISSALS = [0, 1, 2, 3] as const;

export type Mode = (typeof MODES)[number];
export type Theme = (typeof THEMES)[number];
export type Font = (typeof FONTS)[number];
export type Density = (typeof DENSITIES)[number];
export type Radius = (typeof RADII)[number];
export type TextSize = (typeof TEXT_SIZES)[number];
export type SidebarState = (typeof SIDEBAR_STATES)[number];
export type Motion = (typeof MOTIONS)[number];
export type InstallPromptDismissals = (typeof INSTALL_PROMPT_DISMISSALS)[number];

export interface Preferences {
  mode: Mode;
  theme: Theme;
  font: Font;
  density: Density;
  radius: Radius;
  textSize: TextSize;
  sidebar: SidebarState;
  motion: Motion;
  installPromptDismissals: InstallPromptDismissals;
}

export const DEFAULT_PREFERENCES: Preferences = {
  mode: 'system',
  theme: 'indigo',
  font: 'inter',
  density: 'comfortable',
  radius: 'default',
  textSize: 'default',
  sidebar: 'expanded',
  motion: 'system',
  installPromptDismissals: 0,
};

const ALLOWED: { [Key in keyof Preferences]: readonly Preferences[Key][] } = {
  mode: MODES,
  theme: THEMES,
  font: FONTS,
  density: DENSITIES,
  radius: RADII,
  textSize: TEXT_SIZES,
  sidebar: SIDEBAR_STATES,
  motion: MOTIONS,
  installPromptDismissals: INSTALL_PROMPT_DISMISSALS,
};

function pick<Key extends keyof Preferences>(
  stored: Record<string, unknown>,
  key: Key,
): Preferences[Key] {
  const value = stored[key];
  const allowed: readonly unknown[] = ALLOWED[key];
  return allowed.includes(value) ? (value as Preferences[Key]) : DEFAULT_PREFERENCES[key];
}

/**
 * Reads stored preferences. Anything missing, unknown or malformed falls back
 * to its default one field at a time, so an old or edited value never breaks
 * the page.
 *
 * @param raw - The stored JSON text, or null when nothing is stored
 * @returns A complete, valid set of preferences
 */
export function parsePreferences(raw: string | null): Preferences {
  if (!raw) return DEFAULT_PREFERENCES;
  let stored: unknown;
  try {
    stored = JSON.parse(raw);
  } catch {
    return DEFAULT_PREFERENCES;
  }
  if (typeof stored !== 'object' || stored === null) return DEFAULT_PREFERENCES;
  const record = stored as Record<string, unknown>;
  return {
    mode: pick(record, 'mode'),
    theme: pick(record, 'theme'),
    font: pick(record, 'font'),
    density: pick(record, 'density'),
    radius: pick(record, 'radius'),
    textSize: pick(record, 'textSize'),
    sidebar: pick(record, 'sidebar'),
    motion: pick(record, 'motion'),
    installPromptDismissals: pick(record, 'installPromptDismissals'),
  };
}

/**
 * The attributes <html> carries for a set of preferences. `system` mode and
 * motion are resolved here, so CSS only ever sees a concrete value.
 *
 * @param preferences - The person's choices
 * @param systemDark - Whether the device asks for a dark appearance
 * @param systemReducedMotion - Whether the device asks for less motion
 */
export function rootAttributes(
  preferences: Preferences,
  systemDark: boolean,
  systemReducedMotion: boolean,
): Record<string, string> {
  const mode = preferences.mode === 'system' ? (systemDark ? 'dark' : 'light') : preferences.mode;
  const motion =
    preferences.motion === 'system'
      ? systemReducedMotion
        ? 'reduced'
        : 'full'
      : preferences.motion;
  return {
    'data-mode': mode,
    'data-theme': preferences.theme,
    'data-font': preferences.font,
    'data-density': preferences.density,
    'data-radius': preferences.radius,
    'data-text': preferences.textSize,
    'data-motion': motion,
  };
}
