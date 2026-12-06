import { z } from 'zod';

const MIN_COOKIE_SECRET_LENGTH = 32;
const DEFAULT_PORT = 4000;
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
    COOKIE_SECRET: z.string().min(MIN_COOKIE_SECRET_LENGTH),
    CLOUDINARY_CLOUD_NAME: z.string().min(1).optional(),
    CLOUDINARY_API_KEY: z.string().min(1).optional(),
    CLOUDINARY_API_SECRET: z.string().min(1).optional(),
    ...AiEnvShape,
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
    if (env.NODE_ENV !== 'production') return;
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
  });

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
 * @throws Error naming each invalid variable. Values are never included, because they are secrets.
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
  throw new Error(`Invalid configuration. ${problems}`);
}
