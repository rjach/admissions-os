import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const MANIFEST_PATH = '/manifest.webmanifest';
const WORKER_PATH = '/sw.js';
const ICON_FILES = [
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  'apple-touch-icon.png',
];
const VERSION_LENGTH = 12;

const here = (name) => new URL(name, import.meta.url);
const sharedManifest = () => JSON.parse(readFileSync(here('./app-manifest.json'), 'utf8'));
const workerSource = (version) =>
  readFileSync(here('./service-worker.js'), 'utf8').replace('__VERSION__', version);

/**
 * The web app manifest for one app: the shared look and icons, with this app's names.
 *
 * @param {{ name: string, shortName: string, description: string }} app
 * @returns {string} The manifest as JSON
 */
export function manifestFor(app) {
  return JSON.stringify(
    {
      id: '/',
      name: app.name,
      short_name: app.shortName,
      description: app.description,
      ...sharedManifest(),
    },
    null,
    2,
  );
}

/**
 * Makes an app installable on a phone's home screen: serves and writes its manifest,
 * icons and service worker, and adds their tags to index.html. The service worker's
 * version is a hash of the build's file names, so each release replaces the last.
 *
 * @param {{ name: string, shortName: string, description: string }} app - The names shown on the home screen
 * @returns {import('vite').Plugin}
 */
export function installableApp(app) {
  return {
    name: 'aos-installable-app',
    configureServer(server) {
      server.middlewares.use(MANIFEST_PATH, (_request, response) => {
        response.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        response.end(manifestFor(app));
      });
      server.middlewares.use(WORKER_PATH, (_request, response) => {
        response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        response.end(workerSource('development'));
      });
      for (const file of ICON_FILES) {
        server.middlewares.use(`/icons/${file}`, (_request, response) => {
          response.setHeader('Content-Type', 'image/png');
          response.end(readFileSync(here(`./icons/${file}`)));
        });
      }
    },
    transformIndexHtml() {
      return [
        { tag: 'link', attrs: { rel: 'manifest', href: MANIFEST_PATH }, injectTo: 'head' },
        {
          tag: 'link',
          attrs: { rel: 'apple-touch-icon', href: '/icons/apple-touch-icon.png' },
          injectTo: 'head',
        },
        {
          tag: 'meta',
          attrs: { name: 'apple-mobile-web-app-title', content: app.shortName },
          injectTo: 'head',
        },
      ];
    },
    generateBundle(_options, bundle) {
      const names = Object.keys(bundle).sort().join('\n');
      const version = createHash('sha256').update(names).digest('hex').slice(0, VERSION_LENGTH);
      this.emitFile({ type: 'asset', fileName: MANIFEST_PATH.slice(1), source: manifestFor(app) });
      this.emitFile({
        type: 'asset',
        fileName: WORKER_PATH.slice(1),
        source: workerSource(version),
      });
      for (const file of ICON_FILES) {
        this.emitFile({
          type: 'asset',
          fileName: `icons/${file}`,
          source: readFileSync(here(`./icons/${file}`)),
        });
      }
    },
  };
}
