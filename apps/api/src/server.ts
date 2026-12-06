import { loadEnv } from './config/env';
import { createAdminAccounts } from './platform/admin-auth/admin-accounts';
import { createAdminSessionResolver } from './platform/admin-auth/admin-session';
import { createBreachCheck } from './platform/auth/breach-check';
import { createSessionResolver } from './platform/auth/session';
import { createDatabase } from './platform/db/database';
import { buildApp } from './platform/http/app';
import { createLogger } from './platform/logger';
import { createRoutes } from './routes';

const SHUTDOWN_SIGNALS = ['SIGINT', 'SIGTERM'] as const;

async function main(): Promise<void> {
  const env = loadEnv(process.env);
  const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.LOG_FORMAT === 'pretty' });
  const db = createDatabase(env.DATABASE_URL);
  const clock = () => new Date();
  const resolveSession = createSessionResolver(db, clock);
  const checkPasswordBreached = createBreachCheck({
    enabled: env.PASSWORD_BREACH_CHECK === 'on',
    fetch,
    logger,
  });
  const adminOrigin = env.ADMIN_ORIGIN;
  const adminAccounts = adminOrigin
    ? createAdminAccounts({
        adminAuth: db.adminAuth,
        clock,
        encryptionKey: env.AUTH_ENCRYPTION_KEY,
        checkPasswordBreached,
        adminOrigin,
      })
    : undefined;
  const routes = createRoutes({
    db,
    clock,
    encryptionKey: env.AUTH_ENCRYPTION_KEY,
    checkPasswordBreached,
    webOrigin: env.WEB_ORIGIN,
    ...(adminAccounts ? { adminAccounts } : {}),
  });
  const secureAdminCookies =
    env.NODE_ENV === 'production' || (adminOrigin?.startsWith('https:') ?? false);
  const app = await buildApp({
    env,
    logger,
    db,
    resolveSession,
    ...(adminOrigin
      ? { resolveAdminSession: createAdminSessionResolver(db.adminAuth, clock, secureAdminCookies) }
      : {}),
    routes,
  });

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
