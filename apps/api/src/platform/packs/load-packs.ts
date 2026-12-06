import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  CORRIDORS_DIRECTORY,
  type PackIssue,
  type PackLibrary,
  type RawPackDirectory,
  parsePackLibrary,
} from '@aos/shared/packs';

/**
 * Pack files failed validation. The message lists every problem as
 * `file path: message`, so a failed start-up names exactly what to fix.
 */
export class PackLoadError extends Error {
  readonly issues: readonly PackIssue[];

  constructor(issues: readonly PackIssue[]) {
    const lines = issues.map((issue) => `  ${issue.file} ${issue.path}: ${issue.message}`);
    super(`Country packs failed validation (${issues.length} problems):\n${lines.join('\n')}`);
    this.name = 'PackLoadError';
    this.issues = issues;
  }
}

async function subdirectories(path: string): Promise<string[]> {
  const entries = await readdir(path, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

async function readPackDirectory(packsRoot: string, directory: string): Promise<RawPackDirectory> {
  const absolute = join(packsRoot, directory);
  const entries = await readdir(absolute, { withFileTypes: true });
  const files = new Map<string, string>();
  const names = entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();
  for (const name of names) files.set(name, await readFile(join(absolute, name), 'utf8'));
  return { directory, files };
}

/**
 * Reads and validates every country pack and corridor overlay under a packs
 * directory: `<root>/<code>/` for countries, `<root>/corridors/<source>-<destination>/`
 * for overlays. Call it at start-up so a broken pack stops the server.
 *
 * @param packsRoot - Absolute path to the `packs` directory
 * @returns The validated library, ready for resolveCorridor
 * @throws PackLoadError listing every problem, with file and JSON path
 */
export async function loadPackLibrary(packsRoot: string): Promise<PackLibrary> {
  const topLevel = await subdirectories(packsRoot);
  const countryCodes = topLevel.filter((name) => name !== CORRIDORS_DIRECTORY);
  const corridorCodes = topLevel.includes(CORRIDORS_DIRECTORY)
    ? await subdirectories(join(packsRoot, CORRIDORS_DIRECTORY))
    : [];
  const countries = await Promise.all(
    countryCodes.map((code) => readPackDirectory(packsRoot, code)),
  );
  const corridors = await Promise.all(
    corridorCodes.map((code) => readPackDirectory(packsRoot, `${CORRIDORS_DIRECTORY}/${code}`)),
  );
  const result = parsePackLibrary({ countries, corridors });
  if (!result.ok) throw new PackLoadError(result.issues);
  return result.library;
}
