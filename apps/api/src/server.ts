import { loadEnv } from './config/env';
import { createSessionResolver } from './platform/auth/session';
import { createDatabase } from './platform/db/database';
import { buildApp } from './platform/http/app';
import { createLogger } from './platform/logger';
import { routes } from './routes';

const SHUTDOWN_SIGNALS = ['SIGINT', 'SIGTERM'] as const;

async function main(): Promise<void> {
  const env = loadEnv(process.env);
  const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.LOG_FORMAT === 'pretty' });
  const db = createDatabase(env.DATABASE_URL);
  const clock = () => new Date();
  const resolveSession = createSessionResolver(db, clock);
  const app = await buildApp({ env, logger, db, resolveSession, routes });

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
