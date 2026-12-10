// Fails when the built portal is heavier than the budget. Run after `vite build`.
//
// The budget is the portal rule made checkable: docs/02-product-map.md (B) asks for
// pages under 150 kB of JavaScript, for students on mid-range phones and slow
// connections. "Initial" is what a first visit must download before anything
// appears: the scripts and styles index.html references. Pages load later, on demand.
//
// Raising a budget needs the founder's approval and a line in the learning log.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const BYTES_PER_KB = 1024;
const BUDGET_KB = {
  // 150 kB: docs/02-product-map.md (B), Release 1 plan area 8. Lower than the staff app's 250.
  initialScript: 150,
  // The theme tokens; the portal loads no font files (it uses the phone's own font).
  initialStyle: 15,
  largestLazyChunk: 60,
};

const distDirectory = fileURLToPath(new URL('../dist', import.meta.url));
const assetsDirectory = join(distDirectory, 'assets');

function gzipKb(filePath) {
  return gzipSync(readFileSync(filePath)).length / BYTES_PER_KB;
}

function referencedAssets(html, extension) {
  const pattern = new RegExp(`/assets/([^"']+\\.${extension})`, 'g');
  return [...new Set([...html.matchAll(pattern)].map((match) => match[1]))];
}

const html = readFileSync(join(distDirectory, 'index.html'), 'utf8');
const initialScripts = referencedAssets(html, 'js');
const initialStyles = referencedAssets(html, 'css');
const lazyScripts = readdirSync(assetsDirectory).filter(
  (file) => file.endsWith('.js') && !initialScripts.includes(file),
);

const sum = (files) =>
  files.reduce((total, file) => total + gzipKb(join(assetsDirectory, file)), 0);
const largest = (files) => Math.max(0, ...files.map((file) => gzipKb(join(assetsDirectory, file))));

const measurements = [
  ['Initial script', sum(initialScripts), BUDGET_KB.initialScript],
  ['Initial style', sum(initialStyles), BUDGET_KB.initialStyle],
  ['Largest lazy chunk', largest(lazyScripts), BUDGET_KB.largestLazyChunk],
];

let overBudget = false;
for (const [label, actual, budget] of measurements) {
  const verdict = actual > budget ? 'OVER' : 'ok';
  if (actual > budget) overBudget = true;
  process.stdout.write(
    `${label.padEnd(20)} ${actual.toFixed(1).padStart(7)} kB gzip   budget ${String(budget).padStart(4)} kB   ${verdict}\n`,
  );
}

if (overBudget) {
  process.stderr.write('\nBundle is over budget. Split the code or remove the dependency.\n');
  process.exit(1);
}
