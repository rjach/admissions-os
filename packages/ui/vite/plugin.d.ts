import type { Plugin } from 'vite';

export function appearanceBoot(): Plugin;

/** The names an installed app shows on the home screen and in the app switcher. */
export interface InstallableAppNames {
  name: string;
  shortName: string;
  description: string;
}

export function installableApp(app: InstallableAppNames): Plugin;
