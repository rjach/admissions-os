import { z } from 'zod';
import { parseEncryptionKey } from '../platform/auth/secret-box';

const MIN_COOKIE_SECRET_LENGTH = 32;
/** The placeholders in docker-compose.yml. Public, so never accepted in production. */
export const DEVELOPMENT_COOKIE_SECRET = 'local-development-only-not-a-real-secret';
export const DEVELOPMENT_ENCRYPTION_KEY = 'bG9jYWwtZGV2LW9ubHkta2V5LW5vdC1hLXNlY3JldCE=';
const PLACEHOLDER_IN_PRODUCTION = 'Is the public development placeholder; set a real secret';
const DEFAULT_PORT = 4000;
// The web container's nginx. Only outside production: there the value must be
// set, because a wrong guess lets a client choose its own rate-limit key.
const DEVELOPMENT_PROXY_HOPS = 1;

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(DEFAULT_PORT),
    HOST: z.string().min(1).default('0.0.0.0'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    // `pretty` needs a development-only package, so it is opt-in and never the default.
    LOG_FORMAT: z.enum(['json', 'pretty']).default('json'),
    DATABASE_URL: z.string().min(1),
    WEB_ORIGIN: z.url(),
    // The admin portal's own origin (the admin. subdomain). Admin changes are accepted
    // only from it. Unset: the admin portal is off and its routes are not served.
    ADMIN_ORIGIN: z.url().optional(),
    COOKIE_SECRET: z.string().min(MIN_COOKIE_SECRET_LENGTH),
    // Seals TOTP secrets at rest. 32 random bytes as base64: `openssl rand -base64 32`.
    AUTH_ENCRYPTION_KEY: z.string().transform((value, context) => {
      const key = parseEncryptionKey(value);
      if (key) return key;
      context.addIssue({ code: 'custom', message: 'Must be 32 bytes, base64 encoded' });
      return z.NEVER;
    }),
    // Checks new passwords against the Have I Been Pwned range API. Off only where there is no network.
    PASSWORD_BREACH_CHECK: z.enum(['on', 'off']).default('on'),
    // How many proxies sit in front of the API. The client address is read that
    // many hops from the right of X-Forwarded-For; anything further left is
    // written by the client and ignored. Required in production.
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).optional(),
    // PostHog error tracking. Unset: errors go to the log only. The project key is
    // public by PostHog's design; only scrubbed reports are sent (platform/error-report.ts).
    POSTHOG_API_KEY: z.string().min(1).optional(),
    // EU cloud by default, so reports stay in the EU.
    POSTHOG_HOST: z.url().default('https://eu.i.posthog.com'),
    // Relative paths resolve from the working directory: apps/api in development, /app in Docker.
    PACKS_DIR: z.string().min(1).default('../../packs'),
    CLOUDINARY_CLOUD_NAME: z.string().min(1).optional(),
    CLOUDINARY_API_KEY: z.string().min(1).optional(),
    CLOUDINARY_API_SECRET: z.string().min(1).optional(),
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV !== 'production') return;
    if (env.TRUST_PROXY_HOPS === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['TRUST_PROXY_HOPS'],
        message: 'Required in production',
      });
    }
    if (env.COOKIE_SECRET === DEVELOPMENT_COOKIE_SECRET) {
      context.addIssue({
        code: 'custom',
        path: ['COOKIE_SECRET'],
        message: PLACEHOLDER_IN_PRODUCTION,
      });
    }
    if (env.AUTH_ENCRYPTION_KEY.equals(Buffer.from(DEVELOPMENT_ENCRYPTION_KEY, 'base64'))) {
      context.addIssue({
        code: 'custom',
        path: ['AUTH_ENCRYPTION_KEY'],
        message: PLACEHOLDER_IN_PRODUCTION,
      });
    }
    const storageKeys = [
      'CLOUDINARY_CLOUD_NAME',
      'CLOUDINARY_API_KEY',
      'CLOUDINARY_API_SECRET',
    ] as const;
    for (const key of storageKeys) {
      if (env[key] === undefined) {
        context.addIssue({ code: 'custom', path: [key], message: 'Required in production' });
      }
    }
  })
  .transform((env) => ({
    ...env,
    TRUST_PROXY_HOPS: env.TRUST_PROXY_HOPS ?? DEVELOPMENT_PROXY_HOPS,
  }));

export type Env = z.infer<typeof EnvSchema>;

/**
 * Reads and validates configuration once, at start-up, so a missing value
 * stops the process instead of failing a request later.
 *
 * @param source - Variables to read, normally process.env
 * @returns The typed configuration
 * @throws ConfigurationError naming each invalid variable. Values are never included, because they are secrets.
 */
export function loadEnv(source: Record<string, string | undefined>): Env {
  // An empty string in an env file means "not set", not "set to nothing".
  const withoutBlanks = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== ''),
  );
  const parsed = EnvSchema.safeParse(withoutBlanks);
  if (parsed.success) return parsed.data;

  const problems = parsed.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
  throw new ConfigurationError(`Invalid configuration. ${problems}`);
}

/** Names the variables that are wrong and never their values, so its message is safe to print. */
export class ConfigurationError extends Error {
  override readonly name = 'ConfigurationError';
}
