import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { ConfigurationError, loadEnv, type Env } from './config/env';
import { createAdminAccounts } from './platform/admin-auth/admin-accounts';
import {
  createAdminSessionResolver,
  usesSecureAdminCookies,
} from './platform/admin-auth/admin-session';
import { createBreachCheck } from './platform/auth/breach-check';
import { createSessionResolver } from './platform/auth/session';
import { usesSecureCookies } from './platform/auth/session-cookie';
import { createDatabase } from './platform/db/database';
import { createAiConsentCheck } from './modules/consent';
import { portalCodeSenderFor } from './platform/portal-auth/portal-code-sender';
import { usesSecurePortalCookies } from './platform/portal-auth/portal-session';
import { createErrorReporter, scrubError, type ErrorSink } from './platform/error-report';
import { buildApp } from './platform/http/app';
import { createLogger } from './platform/logger';
import { loadPackLibrary } from './platform/packs/load-packs';
import { createPostHogErrorSink } from './platform/posthog-errors';
import { createScanner } from './platform/storage/clamav';
import {
  createCloudinaryStorage,
  unconfiguredStorage,
} from './platform/storage/cloudinary-storage';
import { createAiGatewayDeps } from './modules/ai';
import {
  billingJobs,
  createDodoSetup,
  createPlanLookup,
  type PlatformInvoicing,
} from './modules/billing';
import { complianceJobs, complianceRecurringJobs } from './modules/compliance';
import { documentJobs } from './modules/documents';
import { createWhatsAppSetup, messagingJobs } from './modules/messaging';
import { organisationDataJobs } from './modules/organisation-data';
import { deriveFieldKey } from './platform/field-encryption';
import { isOnGloballyAndForTenant } from './platform/flags/feature-flags';
import { createJobRegistry, createJobRunner, DEFAULT_JOB_RUNNER_OPTIONS } from './platform/jobs';
import { createRoutes } from './routes';

const SHUTDOWN_SIGNALS = ['SIGINT', 'SIGTERM'] as const;

async function main(): Promise<void> {
  const env = loadEnv(process.env);
  const logger = createLogger({ level: env.LOG_LEVEL, pretty: env.LOG_FORMAT === 'pretty' });
  const errorSinks: ErrorSink[] = env.POSTHOG_API_KEY
    ? [
        createPostHogErrorSink({
          apiKey: env.POSTHOG_API_KEY,
          host: env.POSTHOG_HOST,
          fetch,
          logger,
        }),
      ]
    : [];
  const reportError = createErrorReporter(errorSinks);
  // Node's default handler prints the message and stack, which can hold personal data.
  for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
    process.on(event, (error: unknown) => {
      void reportError(logger, error, { route: `process:${event}` }).finally(() => process.exit(1));
    });
  }

  // A pack that fails validation stops start-up: the product must never serve rules it cannot cite.
  const packs = await loadPackLibrary(resolve(env.PACKS_DIR));
  logger.info(
    { countryPacks: [...packs.countries.keys()], corridors: [...packs.corridors.keys()] },
    'country packs loaded',
  );
  const db = createDatabase(env.DATABASE_URL);
  const clock = () => new Date();
  const resolveSession = createSessionResolver(db, clock, usesSecureCookies(env));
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
  // Both are required in production (config/env.ts). Elsewhere, without them, uploads report
  // that storage is not configured, or stay in quarantine because nothing can scan them.
  const storage =
    env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET
      ? createCloudinaryStorage({
          cloudName: env.CLOUDINARY_CLOUD_NAME,
          apiKey: env.CLOUDINARY_API_KEY,
          apiSecret: env.CLOUDINARY_API_SECRET,
        })
      : unconfiguredStorage;
  const scan = createScanner(
    env.CLAMAV_HOST && env.CLAMAV_PORT
      ? { host: env.CLAMAV_HOST, port: env.CLAMAV_PORT }
      : undefined,
    logger,
  );
  // AI is off unless Admissions OS turns its flag on for everyone and for the
  // organisation (founder, 6 December 2026). A call about a student also needs the
  // student's current consent, with AI reading and sending data abroad (area 8).
  const ai = createAiGatewayDeps({
    database: db,
    env,
    fetch,
    isFeatureOn: (flagKey, orgId) => isOnGloballyAndForTenant(db.global, flagKey, orgId),
    hasAiConsent: createAiConsentCheck(db),
    now: clock,
  });
  // WhatsApp: the fake outside production by default; off in production unless set to meta.
  const whatsApp = createWhatsAppSetup(env, fetch);
  logger.info({ whatsAppMode: whatsApp.mode }, 'whatsapp configured');
  // Dodo: the fake outside production by default; off in production until its keys are set.
  const dodo = createDodoSetup(env, fetch);
  logger.info({ dodoMode: dodo.mode }, 'dodo configured');
  // Required in production (config/env.ts); synthetic values elsewhere.
  const invoicing = platformInvoicingFrom(env);
  logger.info({ platformInvoicingApproved: invoicing.approved }, 'our invoicing configured');
  const fieldKey = deriveFieldKey(env.AUTH_ENCRYPTION_KEY);
  const jobRunner = createJobRunner(
    {
      db,
      jobs: createJobRegistry([
        ...documentJobs({
          storage,
          scan,
          logger,
          fieldKey,
          ai,
        }),
        ...complianceJobs({ storage, scan, logger }),
        ...messagingJobs({ setup: whatsApp, fieldKey, packs, ai }),
        ...organisationDataJobs({ storage, fieldKey }),
        ...billingJobs({
          setup: dodo,
          findPlan: createPlanLookup(db.global),
          directory: db.directory,
        }),
      ]),
      recurring: complianceRecurringJobs,
      logger,
      reportError: (error, kind) => reportError(logger, error, { route: `job:${kind}` }),
      clock,
    },
    {
      ...DEFAULT_JOB_RUNNER_OPTIONS,
      // IDs only: the lease owner is stored on the job.
      workerId: `api-${randomUUID()}`,
      concurrency: env.JOB_CONCURRENCY,
    },
  );
  const routes = createRoutes({
    db,
    storage,
    scan,
    logger,
    packs,
    clock,
    ai,
    encryptionKey: env.AUTH_ENCRYPTION_KEY,
    checkPasswordBreached,
    webOrigin: env.WEB_ORIGIN,
    whatsApp,
    billing: { dodo, invoicing },
    ...(adminAccounts ? { adminAccounts } : {}),
    portal: {
      origin: env.PORTAL_ORIGIN,
      secureCookies: usesSecurePortalCookies(env),
      sendCode: portalCodeSenderFor(env.PORTAL_CODE_DELIVERY, {
        nodeEnv: env.NODE_ENV,
        directory: tmpdir(),
        clock,
      }),
    },
  });
  const app = await buildApp({
    env,
    logger,
    db,
    resolveSession,
    ...(adminOrigin
      ? {
          resolveAdminSession: createAdminSessionResolver(
            db.adminAuth,
            clock,
            usesSecureAdminCookies({ NODE_ENV: env.NODE_ENV, ADMIN_ORIGIN: adminOrigin }),
          ),
        }
      : {}),
    routes,
    reportError,
  });

  for (const signal of SHUTDOWN_SIGNALS) {
    // Finish requests in flight and let running jobs finish (or give back their
    // leases) before exiting, so a deploy never cuts a write in half.
    process.once(signal, () => {
      logger.info({ signal }, 'shutting down');
      void Promise.all([app.close(), jobRunner.stop()])
        .then(() => db.disconnect())
        .then(() => process.exit(0));
    });
  }

  await app.listen({ port: env.PORT, host: env.HOST });
  if (env.JOB_WORKERS === 'on') jobRunner.start();
  else logger.warn({ jobWorkers: 'off' }, 'background jobs are not run by this process');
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

/**
 * Our invoicing from configuration (docs/12-platform-admin.md, "Payments (NPR)").
 * Seller and bank are null unless every field of each is set; issuing then answers
 * `unavailable`. Not approved until PLATFORM_INVOICING_APPROVED is `yes`.
 */
function platformInvoicingFrom(env: Env): PlatformInvoicing {
  const seller =
    env.PLATFORM_SELLER_NAME && env.PLATFORM_SELLER_PAN && env.PLATFORM_SELLER_ADDRESS
      ? {
          name: env.PLATFORM_SELLER_NAME,
          panNumber: env.PLATFORM_SELLER_PAN,
          address: env.PLATFORM_SELLER_ADDRESS,
        }
      : null;
  const bank =
    env.PLATFORM_SELLER_BANK_NAME &&
    env.PLATFORM_SELLER_BANK_ACCOUNT_NAME &&
    env.PLATFORM_SELLER_BANK_ACCOUNT_NUMBER &&
    env.PLATFORM_SELLER_BANK_BRANCH
      ? {
          bankName: env.PLATFORM_SELLER_BANK_NAME,
          accountName: env.PLATFORM_SELLER_BANK_ACCOUNT_NAME,
          accountNumber: env.PLATFORM_SELLER_BANK_ACCOUNT_NUMBER,
          branch: env.PLATFORM_SELLER_BANK_BRANCH,
        }
      : null;
  return {
    approved: env.PLATFORM_INVOICING_APPROVED === 'yes',
    seller,
    bank,
    paymentDays: env.PLATFORM_INVOICE_PAYMENT_DAYS,
  };
}
