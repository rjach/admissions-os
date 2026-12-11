import { execFileSync } from 'node:child_process';
import type { TestProject } from 'vitest/node';

/**
 * A separate database on the local MongoDB, so integration tests never touch
 * development data. It is never reset: each test creates its own organisations,
 * so rows left by earlier runs cannot change a result.
 */
const DEFAULT_TEST_DATABASE_URL =
  'mongodb://127.0.0.1:27017/admissions_os_test?replicaSet=rs0&directConnection=true';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

function assertIsTestDatabase(databaseUrl: string): void {
  const databaseName = new URL(databaseUrl).pathname.slice(1);
  if (!databaseName.endsWith('_test')) {
    throw new Error(
      `Integration tests write to their database. Refusing to use "${databaseName}": the name must end in _test.`,
    );
  }
}

function pushSchema(databaseUrl: string): void {
  try {
    execFileSync(
      process.platform === 'win32' ? 'cmd.exe' : 'pnpm',
      process.platform === 'win32'
        ? ['/d', '/c', 'pnpm.cmd', 'exec', 'prisma', 'db', 'push', '--skip-generate']
        : ['exec', 'prisma', 'db', 'push', '--skip-generate'],
      {
        env: { ...process.env, DATABASE_URL: databaseUrl },
        stdio: 'pipe',
      },
    );
  } catch (error) {
    const stderr = (error as { stderr?: Buffer }).stderr?.toString('utf8') ?? '';
    throw new Error(
      `Could not create the test schema. Is MongoDB running (pnpm db:up)?\n${stderr}`,
      { cause: error },
    );
  }
}

/** Creates the schema and indexes on the test database, then hands its URL to the tests. */
export default function setup(project: TestProject): void {
  const databaseUrl = process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL;
  assertIsTestDatabase(databaseUrl);
  pushSchema(databaseUrl);
  project.provide('databaseUrl', databaseUrl);
}
