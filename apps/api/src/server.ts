import { resolve } from 'node:path';
import { loadEnv } from './config/env';
import { noSessionsYet } from './platform/auth/session';
import { createDatabase } from './platform/db/database';
import { buildApp } from './platform/http/app';
import { createLogger } from './platform/logger';
import { loadPackLibrary } from './platform/packs/load-packs';
import { routes } from './routes';

const SHUTDOWN_SIGNALS = ['SIGINT', 'SIGTERM'] as const;

async function main(): Promise<void> {
  const env = loadEnv(process.env);
  const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.LOG_FORMAT === 'pretty' });
  // A pack that fails validation stops start-up: the product must never serve rules it cannot cite.
  const packs = await loadPackLibrary(resolve(env.PACKS_DIR));
  logger.info(
    { countryPacks: [...packs.countries.keys()], corridors: [...packs.corridors.keys()] },
    'country packs loaded',
  );
  const db = createDatabase(env.DATABASE_URL);
  const app = await buildApp({ env, logger, db, resolveSession: noSessionsYet, routes });

  for (const signal of SHUTDOWN_SIGNALS) {
    // Finish requests in flight before exiting, so a deploy never cuts a write in half.
    process.once(signal, () => {
      logger.info({ signal }, 'shutting down');
      void app
        .close()
        .then(() => db.disconnect())
        .then(() => process.exit(0));
    });
  }

  await app.listen({ port: env.PORT, host: env.HOST });
}

main().catch((error: unknown) => {
  // The logger may not exist yet (configuration can be what failed), so this
  // is the one place that writes to stderr directly.
  process.stderr.write(`Failed to start: ${error instanceof Error ? error.message : 'unknown'}\n`);
  process.exit(1);
});
