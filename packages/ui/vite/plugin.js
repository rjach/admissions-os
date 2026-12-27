import { readFileSync } from 'node:fs';

const BOOT_PATH = '/appearance-boot.js';
const bootScript = () => readFileSync(new URL('./appearance-boot.js', import.meta.url), 'utf8');

/**
 * Serves the appearance boot script at /appearance-boot.js in development and
 * writes it into the build, so both apps load one copy from their own origin.
 *
 * @returns {import('vite').Plugin}
 */
export function appearanceBoot() {
  return {
    name: 'aos-appearance-boot',
    configureServer(server) {
      server.middlewares.use(BOOT_PATH, (_request, response) => {
        response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        response.end(bootScript());
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: BOOT_PATH.slice(1), source: bootScript() });
    },
  };
}

export { installableApp } from './installable-app.js';
