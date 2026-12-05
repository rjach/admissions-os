// Fails when any package.json lists a dependency that is not on the allowlist,
// lists a runtime dependency that is approved for development only, or uses a
// version range instead of an exact version.
//
// The allowlist is .claude/allowed-deps.json. See .claude/rules/dependencies.md.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WORKSPACE_SCOPE = '@aos/';
const WORKSPACE_FOLDERS = ['apps', 'packages'];
const EXACT_VERSION = /^\d+\.\d+\.\d+(-[\w.]+)?$/;

const root = fileURLToPath(new URL('..', import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

const allowlist = readJson(join(root, '.claude', 'allowed-deps.json'));
const runtimeAllowed = new Set(Object.keys(allowlist.runtime));
const anyAllowed = new Set([...runtimeAllowed, ...Object.keys(allowlist.development)]);

function packageFiles() {
  const files = [join(root, 'package.json')];
  for (const folder of WORKSPACE_FOLDERS) {
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
      if (entry.isDirectory()) files.push(join(root, folder, entry.name, 'package.json'));
    }
  }
  return files;
}

const problems = [];

for (const file of packageFiles()) {
  const manifest = readJson(file);
  const label = manifest.name;
  const groups = [
    ['dependencies', runtimeAllowed, 'is not approved as a runtime dependency'],
    ['devDependencies', anyAllowed, 'is not on the allowlist'],
  ];
  for (const [group, allowed, complaint] of groups) {
    for (const [name, version] of Object.entries(manifest[group] ?? {})) {
      if (name.startsWith(WORKSPACE_SCOPE)) continue;
      if (!allowed.has(name)) problems.push(`${label}: ${name} ${complaint}`);
      if (!EXACT_VERSION.test(version)) {
        problems.push(`${label}: ${name} must use an exact version, not "${version}"`);
      }
    }
  }
}

if (problems.length > 0) {
  process.stderr.write(`Dependency check failed:\n  - ${problems.join('\n  - ')}\n`);
  process.stderr.write('See .claude/rules/dependencies.md.\n');
  process.exit(1);
}
process.stdout.write('Dependency check passed.\n');
