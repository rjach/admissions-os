import { ConfigurationError, loadEnv } from './config/env';
import { createBreachCheck } from './platform/auth/breach-check';
import { createSessionResolver } from './platform/auth/session';
import { usesSecureCookies } from './platform/auth/session-cookie';
import { createDatabase } from './platform/db/database';
import { reportUnexpectedError, scrubError } from './platform/error-report';
import { buildApp } from './platform/http/app';
import { createLogger } from './platform/logger';
import { createRoutes } from './routes';

const SHUTDOWN_SIGNALS = ['SIGINT', 'SIGTERM'] as const;

async function main(): Promise<void> {
  const env = loadEnv(process.env);
  const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.LOG_FORMAT === 'pretty' });
  // Node's default handler prints the message and stack, which can hold personal data.
  for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
    process.on(event, (error: unknown) => {
      reportUnexpectedError(logger, error, { route: `process:${event}` });
      process.exit(1);
    });
  }
  const db = createDatabase(env.DATABASE_URL);
  const clock = () => new Date();
  const resolveSession = createSessionResolver(db, clock, usesSecureCookies(env));
  const routes = createRoutes({
    db,
    clock,
    encryptionKey: env.AUTH_ENCRYPTION_KEY,
    checkPasswordBreached: createBreachCheck({
      enabled: env.PASSWORD_BREACH_CHECK === 'on',
      fetch,
      logger,
    }),
    webOrigin: env.WEB_ORIGIN,
  });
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
  // is the one place that writes to stderr directly. Only a configuration error's
  // message is printed: a driver error can quote the database URL and its password.
  const detail =
    error instanceof ConfigurationError ? error.message : JSON.stringify(scrubError(error));
  process.stderr.write(`Failed to start: ${detail}\n`);
  process.exit(1);
});
