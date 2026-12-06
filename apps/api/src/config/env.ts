import { z } from 'zod';

const MIN_COOKIE_SECRET_LENGTH = 32;
const DEFAULT_PORT = 4000;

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
    // Relative paths resolve from the working directory: apps/api in development, /app in Docker.
    PACKS_DIR: z.string().min(1).default('../../packs'),
    CLOUDINARY_CLOUD_NAME: z.string().min(1).optional(),
    CLOUDINARY_API_KEY: z.string().min(1).optional(),
    CLOUDINARY_API_SECRET: z.string().min(1).optional(),
  })
  .superRefine((env, context) => {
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

/**
 * Reads and validates configuration once, at start-up, so a missing value
 * stops the process instead of failing a request later.
 *
 * @param source - Variables to read, normally process.env
 * @returns The typed configuration
 * @throws Error naming each invalid variable. Values are never included, because they are secrets.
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
  throw new Error(`Invalid configuration. ${problems}`);
}
