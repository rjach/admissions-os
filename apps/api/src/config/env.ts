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

// Model IDs from the claude-api skill's model table (cached 2026-11-03), read 6 December 2026.
// The smallest model that passes a purpose's evaluation is chosen per purpose; these are the defaults.
const DEFAULT_AI_MODEL_FAST = 'claude-haiku-5-5';
const DEFAULT_AI_MODEL_STRONG = 'claude-opus-5-5';

/** A comma-separated list, as written in an env file, read as trimmed non-empty items. */
const CommaListSchema = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0),
  );

/**
 * The AI gateway's settings. Without an API key, AI is off and every AI call
 * answers `ai_unavailable`, so the rest of the product keeps working.
 */
const AiEnvShape = {
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  AI_MODEL_FAST: z.string().min(1).default(DEFAULT_AI_MODEL_FAST),
  AI_MODEL_STRONG: z.string().min(1).default(DEFAULT_AI_MODEL_STRONG),
  /** Purpose IDs switched off for every organisation, for example `rules.refusal_probe`. */
  AI_DISABLED_PURPOSES: CommaListSchema,
  /** Hard cap on model spend per organisation per calendar month (UTC), in US cents. */
  AI_MONTHLY_BUDGET_MINOR_UNITS: z.coerce.number().int().nonnegative().optional(),
};

/**
 * Placeholders for the WhatsApp fake (`WHATSAPP_MODE=fake`), so local work needs no Meta app.
 * Public, and the fake is refused in production, so they never protect real data.
 */
export const DEVELOPMENT_WHATSAPP_APP_SECRET = 'local-development-whatsapp-app-secret';
export const DEVELOPMENT_WHATSAPP_VERIFY_TOKEN = 'local-development-whatsapp-verify-token';
export const DEVELOPMENT_WHATSAPP_TOKEN_KEY = 'bG9jYWwtZGV2LXdoYXRzYXBwLXRva2VuLWtleS0hISE=';
const MIN_WHATSAPP_SECRET_LENGTH = 16;
// Meta's IDs (app, Embedded Signup configuration) are decimal digits.
const META_ID_PATTERN = /^\d{1,30}$/;
// Graph API versions look like v23.0. Which version to use is the founder's choice when the app exists.
const GRAPH_VERSION_PATTERN = /^v\d{1,3}\.\d{1,2}$/;

/** A 32-byte key as base64, the form AUTH_ENCRYPTION_KEY and WHATSAPP_TOKEN_KEY take. */
const EncryptionKeySchema = z.string().transform((value, context) => {
  const key = parseEncryptionKey(value);
  if (key) return key;
  context.addIssue({ code: 'custom', message: 'Must be 32 bytes, base64 encoded' });
  return z.NEVER;
});

/**
 * WhatsApp (Release 1, area 9). `fake`: an in-memory gateway for development and tests,
 * refused in production. `meta`: the Graph API; every key below is then required. Unset in
 * production: WhatsApp is not set up, connecting answers `unavailable` and the webhook refuses
 * every request.
 */
const WhatsAppEnvShape = {
  WHATSAPP_MODE: z.enum(['fake', 'meta']).optional(),
  WHATSAPP_APP_ID: z.string().regex(META_ID_PATTERN).optional(),
  WHATSAPP_APP_SECRET: z.string().min(MIN_WHATSAPP_SECRET_LENGTH).optional(),
  WHATSAPP_CONFIG_ID: z.string().regex(META_ID_PATTERN).optional(),
  WHATSAPP_GRAPH_VERSION: z.string().regex(GRAPH_VERSION_PATTERN).optional(),
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: z.string().min(MIN_WHATSAPP_SECRET_LENGTH).optional(),
  WHATSAPP_TOKEN_KEY: EncryptionKeySchema.optional(),
  // Where Meta reaches this API from the internet. Webhook callback URLs are built from it.
  PUBLIC_API_ORIGIN: z.url().optional(),
};

const WHATSAPP_META_REQUIRED = [
  'WHATSAPP_APP_ID',
  'WHATSAPP_APP_SECRET',
  'WHATSAPP_CONFIG_ID',
  'WHATSAPP_GRAPH_VERSION',
  'WHATSAPP_WEBHOOK_VERIFY_TOKEN',
  'WHATSAPP_TOKEN_KEY',
  'PUBLIC_API_ORIGIN',
] as const;

/** `off`: WhatsApp is not set up on this server (production without WHATSAPP_MODE). */
export type WhatsAppMode = 'fake' | 'meta' | 'off';

/**
 * The WhatsApp mode in effect, and the fake's placeholders. Outside production the fake is
 * the default, so local work and tests need no Meta app; in production nothing is assumed.
 */
function whatsAppDefaults(env: {
  NODE_ENV: 'development' | 'test' | 'production';
  WHATSAPP_MODE?: 'fake' | 'meta' | undefined;
  WHATSAPP_APP_SECRET?: string | undefined;
  WHATSAPP_WEBHOOK_VERIFY_TOKEN?: string | undefined;
  WHATSAPP_TOKEN_KEY?: Buffer | undefined;
}) {
  const mode: WhatsAppMode = env.WHATSAPP_MODE ?? (env.NODE_ENV === 'production' ? 'off' : 'fake');
  if (mode !== 'fake') return { WHATSAPP_MODE: mode };
  return {
    WHATSAPP_MODE: mode,
    WHATSAPP_APP_SECRET: env.WHATSAPP_APP_SECRET ?? DEVELOPMENT_WHATSAPP_APP_SECRET,
    WHATSAPP_WEBHOOK_VERIFY_TOKEN:
      env.WHATSAPP_WEBHOOK_VERIFY_TOKEN ?? DEVELOPMENT_WHATSAPP_VERIFY_TOKEN,
    WHATSAPP_TOKEN_KEY:
      env.WHATSAPP_TOKEN_KEY ?? Buffer.from(DEVELOPMENT_WHATSAPP_TOKEN_KEY, 'base64'),
  };
}

/**
 * Placeholder for the Dodo fake (`DODO_MODE=fake`). Public, and the fake is refused in
 * production, so it never protects a real payment. The `whsec_` form is Dodo's (Standard Webhooks).
 */
export const DEVELOPMENT_DODO_WEBHOOK_SECRET = `whsec_${Buffer.from(
  'local-development-dodo-webhook-key',
).toString('base64')}`;
const WEBHOOK_SECRET_PREFIX = 'whsec_';
const MIN_WEBHOOK_KEY_BYTES = 16;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

/** A Standard Webhooks secret, `whsec_<base64>`, read as the signing key bytes. */
const WebhookSecretSchema = z.string().transform((value, context) => {
  const encoded = value.startsWith(WEBHOOK_SECRET_PREFIX)
    ? value.slice(WEBHOOK_SECRET_PREFIX.length)
    : '';
  const key = BASE64_PATTERN.test(encoded) ? Buffer.from(encoded, 'base64') : Buffer.alloc(0);
  if (key.length >= MIN_WEBHOOK_KEY_BYTES) return key;
  context.addIssue({ code: 'custom', message: 'Must be whsec_ followed by a base64 key' });
  return z.NEVER;
});

/**
 * Dodo Payments, the billing rail outside Nepal (Release 1, area 11). `fake`: an in-memory
 * gateway, the default outside production, refused in production. `test` and `live`: Dodo's
 * test and live API hosts; the key and the webhook secret are then required. Unset in
 * production: Dodo is off until its written pre-approval and the keys exist, and every Dodo
 * route answers `unavailable`.
 */
const DodoEnvShape = {
  DODO_MODE: z.enum(['fake', 'test', 'live']).optional(),
  DODO_API_KEY: z.string().min(1).optional(),
  DODO_WEBHOOK_SECRET: WebhookSecretSchema.optional(),
};

const DODO_KEYS_REQUIRED = ['DODO_API_KEY', 'DODO_WEBHOOK_SECRET'] as const;

/** `off`: Dodo is not set up on this server. */
export type DodoMode = 'fake' | 'test' | 'live' | 'off';

function dodoDefaults(env: {
  NODE_ENV: 'development' | 'test' | 'production';
  DODO_MODE?: 'fake' | 'test' | 'live' | undefined;
  DODO_WEBHOOK_SECRET?: Buffer | undefined;
}) {
  const mode: DodoMode = env.DODO_MODE ?? (env.NODE_ENV === 'production' ? 'off' : 'fake');
  if (mode !== 'fake') return { DODO_MODE: mode };
  return {
    DODO_MODE: mode,
    DODO_WEBHOOK_SECRET:
      env.DODO_WEBHOOK_SECRET ??
      Buffer.from(DEVELOPMENT_DODO_WEBHOOK_SECRET.slice(WEBHOOK_SECRET_PREFIX.length), 'base64'),
  };
}

/** What we print as the seller on our own invoices outside production, when nothing is set. */
export const SYNTHETIC_SELLER = {
  PLATFORM_SELLER_NAME: 'Synthetic Seller, not a real invoice',
  PLATFORM_SELLER_PAN: '000000000',
  PLATFORM_SELLER_ADDRESS: 'Synthetic address, not for use',
  PLATFORM_SELLER_BANK_NAME: 'Synthetic Bank, not for payment',
  PLATFORM_SELLER_BANK_ACCOUNT_NAME: 'Synthetic Seller, not for payment',
  PLATFORM_SELLER_BANK_ACCOUNT_NUMBER: 'SYNTHETIC-ACCOUNT-000',
  PLATFORM_SELLER_BANK_BRANCH: 'Synthetic branch, not for payment',
} as const;
/** Days from the issue day to the due date printed on our invoices, when not configured. */
const DEFAULT_INVOICE_PAYMENT_DAYS = 15;
const MAX_INVOICE_PAYMENT_DAYS = 90;
const SELLER_TEXT_MAX_LENGTH = 200;
const SellerTextSchema = z.string().trim().min(1).max(SELLER_TEXT_MAX_LENGTH).optional();

/**
 * Our own details as the seller on invoices to consultancies (`docs/12-platform-admin.md`,
 * "Payments (NPR)"). Unset in production: issuing an invoice is refused. Outside production the
 * synthetic seller stands in, so local work never needs real details.
 */
const SellerEnvShape = {
  PLATFORM_SELLER_NAME: SellerTextSchema,
  PLATFORM_SELLER_PAN: SellerTextSchema,
  PLATFORM_SELLER_ADDRESS: SellerTextSchema,
  // Our bank account, printed on every invoice so the consultancy knows where to pay.
  PLATFORM_SELLER_BANK_NAME: SellerTextSchema,
  PLATFORM_SELLER_BANK_ACCOUNT_NAME: SellerTextSchema,
  PLATFORM_SELLER_BANK_ACCOUNT_NUMBER: SellerTextSchema,
  PLATFORM_SELLER_BANK_BRANCH: SellerTextSchema,
  // The due date printed on an invoice: this many days after the issue day.
  PLATFORM_INVOICE_PAYMENT_DAYS: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_INVOICE_PAYMENT_DAYS)
    .default(DEFAULT_INVOICE_PAYMENT_DAYS),
  // `yes` records that our accountant signed off the invoice and credit note format: the VAT
  // registration and rate, the BS date, the heading, the total in words and the billing
  // software rules (founder, 10 December 2026). Unset in production: issuing an invoice or a
  // credit note is refused. Outside production it defaults to `yes`.
  PLATFORM_INVOICING_APPROVED: z.enum(['yes']).optional(),
};

type SellerKey = keyof typeof SYNTHETIC_SELLER;

function sellerDefaults(
  env: { NODE_ENV: 'development' | 'test' | 'production' } & Partial<
    Record<SellerKey, string | undefined>
  > & { PLATFORM_INVOICING_APPROVED?: 'yes' | undefined },
) {
  if (env.NODE_ENV === 'production') return {};
  const or = (key: SellerKey) => env[key] ?? SYNTHETIC_SELLER[key];
  return {
    PLATFORM_SELLER_NAME: or('PLATFORM_SELLER_NAME'),
    PLATFORM_SELLER_PAN: or('PLATFORM_SELLER_PAN'),
    PLATFORM_SELLER_ADDRESS: or('PLATFORM_SELLER_ADDRESS'),
    PLATFORM_SELLER_BANK_NAME: or('PLATFORM_SELLER_BANK_NAME'),
    PLATFORM_SELLER_BANK_ACCOUNT_NAME: or('PLATFORM_SELLER_BANK_ACCOUNT_NAME'),
    PLATFORM_SELLER_BANK_ACCOUNT_NUMBER: or('PLATFORM_SELLER_BANK_ACCOUNT_NUMBER'),
    PLATFORM_SELLER_BANK_BRANCH: or('PLATFORM_SELLER_BANK_BRANCH'),
    PLATFORM_INVOICING_APPROVED: env.PLATFORM_INVOICING_APPROVED ?? ('yes' as const),
  };
}

const MAX_TCP_PORT = 65_535;
const MAX_JOB_CONCURRENCY = 16;
const DEFAULT_JOB_CONCURRENCY = 2;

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
    // The student portal's own origin. Portal changes are accepted only from it, and portal
    // invite links point at it. Unset: staff cannot invite students and every portal change is refused.
    PORTAL_ORIGIN: z.url().optional(),
    // How portal sign-in codes reach the student. `file`: a development fake that writes them
    // to aos-portal-codes.jsonl in the temp folder; refused in production. `none`: sign-in
    // answers `unavailable` (production until an email vendor is added in area 12).
    PORTAL_CODE_DELIVERY: z.enum(['file', 'none']).optional(),
    COOKIE_SECRET: z.string().min(MIN_COOKIE_SECRET_LENGTH),
    // Seals TOTP secrets at rest. 32 random bytes as base64: `openssl rand -base64 32`.
    AUTH_ENCRYPTION_KEY: EncryptionKeySchema,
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
    ...AiEnvShape,
    ...WhatsAppEnvShape,
    ...DodoEnvShape,
    ...SellerEnvShape,

    // clamd, the malware scanner. Without it every upload stays in quarantine.
    CLAMAV_HOST: z.string().min(1).optional(),
    CLAMAV_PORT: z.coerce.number().int().min(1).max(MAX_TCP_PORT).optional(),

    // Background jobs (the upload check, AI reading) in this process. `on` by default
    // outside production; production must say, because with it off nothing checks uploads.
    JOB_WORKERS: z.enum(['on', 'off']).optional(),
    // Jobs run at once in this process.
    JOB_CONCURRENCY: z.coerce
      .number()
      .int()
      .min(1)
      .max(MAX_JOB_CONCURRENCY)
      .default(DEFAULT_JOB_CONCURRENCY),
  })
  .superRefine((env, context) => {
    if (env.ANTHROPIC_API_KEY !== undefined && env.AI_MONTHLY_BUDGET_MINOR_UNITS === undefined) {
      // A key without a cap would let one organisation spend without limit.
      context.addIssue({
        code: 'custom',
        path: ['AI_MONTHLY_BUDGET_MINOR_UNITS'],
        message: 'Required when ANTHROPIC_API_KEY is set',
      });
    }
    if (env.WHATSAPP_MODE === 'meta') {
      // Fail at start-up, not on the first message: a half-configured Meta app would drop events.
      for (const key of WHATSAPP_META_REQUIRED) {
        if (env[key] === undefined) {
          context.addIssue({
            code: 'custom',
            path: [key],
            message: 'Required when WHATSAPP_MODE is meta',
          });
        }
      }
    }
    if (env.DODO_MODE === 'test' || env.DODO_MODE === 'live') {
      for (const key of DODO_KEYS_REQUIRED) {
        if (env[key] === undefined) {
          context.addIssue({
            code: 'custom',
            path: [key],
            message: `Required when DODO_MODE is ${env.DODO_MODE}`,
          });
        }
      }
    }
    if (env.NODE_ENV !== 'production') return;
    if (env.DODO_MODE === 'fake') {
      context.addIssue({
        code: 'custom',
        path: ['DODO_MODE'],
        message: 'The Dodo fake is for development only',
      });
    }
    const developmentDodoKey = Buffer.from(
      DEVELOPMENT_DODO_WEBHOOK_SECRET.slice(WEBHOOK_SECRET_PREFIX.length),
      'base64',
    );
    if (env.DODO_WEBHOOK_SECRET?.equals(developmentDodoKey)) {
      context.addIssue({
        code: 'custom',
        path: ['DODO_WEBHOOK_SECRET'],
        message: PLACEHOLDER_IN_PRODUCTION,
      });
    }
    for (const [key, placeholder] of Object.entries(SYNTHETIC_SELLER)) {
      if (env[key as keyof typeof SYNTHETIC_SELLER] === placeholder) {
        context.addIssue({ code: 'custom', path: [key], message: PLACEHOLDER_IN_PRODUCTION });
      }
    }
    if (env.WHATSAPP_MODE === 'fake') {
      context.addIssue({
        code: 'custom',
        path: ['WHATSAPP_MODE'],
        message: 'The WhatsApp fake is for development only',
      });
    }
    const whatsAppPlaceholders = [
      ['WHATSAPP_APP_SECRET', env.WHATSAPP_APP_SECRET === DEVELOPMENT_WHATSAPP_APP_SECRET],
      [
        'WHATSAPP_WEBHOOK_VERIFY_TOKEN',
        env.WHATSAPP_WEBHOOK_VERIFY_TOKEN === DEVELOPMENT_WHATSAPP_VERIFY_TOKEN,
      ],
      [
        'WHATSAPP_TOKEN_KEY',
        env.WHATSAPP_TOKEN_KEY?.equals(Buffer.from(DEVELOPMENT_WHATSAPP_TOKEN_KEY, 'base64')) ??
          false,
      ],
    ] as const;
    for (const [key, isPlaceholder] of whatsAppPlaceholders) {
      if (isPlaceholder) {
        context.addIssue({ code: 'custom', path: [key], message: PLACEHOLDER_IN_PRODUCTION });
      }
    }
    if (env.PORTAL_CODE_DELIVERY === 'file') {
      context.addIssue({
        code: 'custom',
        path: ['PORTAL_CODE_DELIVERY'],
        message: 'The file fake writes codes to disk and is for development only',
      });
    }
    if (env.TRUST_PROXY_HOPS === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['TRUST_PROXY_HOPS'],
        message: 'Required in production',
      });
    }
    if (env.JOB_WORKERS === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['JOB_WORKERS'],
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
    const requiredInProduction = [
      'CLOUDINARY_CLOUD_NAME',
      'CLOUDINARY_API_KEY',
      'CLOUDINARY_API_SECRET',
      'CLAMAV_HOST',
      'CLAMAV_PORT',
    ] as const;
    for (const key of requiredInProduction) {
      if (env[key] === undefined) {
        context.addIssue({ code: 'custom', path: [key], message: 'Required in production' });
      }
    }
  })
  .transform((env) => ({
    ...env,
    ...whatsAppDefaults(env),
    ...dodoDefaults(env),
    ...sellerDefaults(env),
    TRUST_PROXY_HOPS: env.TRUST_PROXY_HOPS ?? DEVELOPMENT_PROXY_HOPS,
    JOB_WORKERS: env.JOB_WORKERS ?? ('on' as const),
    PORTAL_CODE_DELIVERY:
      env.PORTAL_CODE_DELIVERY ?? (env.NODE_ENV === 'production' ? 'none' : 'file'),
  }));

export type Env = z.infer<typeof EnvSchema>;

const AiEnvSchema = z.object(AiEnvShape);

/** The AI settings alone, for tools such as the evaluation runner that start no server. */
export type AiEnv = z.infer<typeof AiEnvSchema>;

/**
 * Reads and validates configuration once, at start-up, so a missing value
 * stops the process instead of failing a request later.
 *
 * @param source - Variables to read, normally process.env
 * @returns The typed configuration
 * @throws ConfigurationError naming each invalid variable. Values are never included, because they are secrets.
 */
export function loadEnv(source: Record<string, string | undefined>): Env {
  return parseSource(EnvSchema, source);
}

/**
 * Reads only the AI settings. Used by command-line tools that need a model but no server.
 *
 * @param source - Variables to read, normally process.env
 * @returns The typed AI settings
 * @throws Error naming each invalid variable, without its value
 */
export function loadAiEnv(source: Record<string, string | undefined>): AiEnv {
  return parseSource(AiEnvSchema, source);
}

function parseSource<TOutput>(
  schema: z.ZodType<TOutput>,
  source: Record<string, string | undefined>,
): TOutput {
  // An empty string in an env file means "not set", not "set to nothing".
  const withoutBlanks = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== ''),
  );
  const parsed = schema.safeParse(withoutBlanks);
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
