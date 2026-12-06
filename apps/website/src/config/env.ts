import { z } from 'zod';

/** An empty value in an env file means "not set". */
const optionalText = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().min(1).optional(),
);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  NEXT_PHASE: z.string().optional(),
  SITE_URL: optionalText.pipe(z.url().optional()),
  RESEND_API_KEY: optionalText,
  DEMO_REQUEST_TO: optionalText.pipe(z.email().optional()),
  DEMO_REQUEST_FROM: optionalText,
  WEBSITE_TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
});

export interface WebsiteEnv {
  isDevelopment: boolean;
  /** The public origin, without a trailing slash. Canonical URLs, the sitemap and Open Graph use it. */
  siteUrl: string;
  /** All three are set, or the demo form reports that email is not configured. */
  demoEmail: { apiKey: string; to: string; from: string } | undefined;
  /** Proxies in front of the site. The client address is read this many hops from the right of X-Forwarded-For. */
  trustProxyHops: number;
}

const LOCAL_SITE_URL = 'http://localhost:3000';
const BUILD_PHASE = 'phase-production-build';

let cached: WebsiteEnv | undefined;

/**
 * Reads the website's configuration once. The only place `process.env` is read.
 *
 * @returns the parsed configuration
 * @throws when a value is malformed, or SITE_URL is missing on a production server
 */
export function websiteEnv(): WebsiteEnv {
  if (cached) return cached;
  const parsed = envSchema.parse(process.env);
  const isProductionServer = parsed.NODE_ENV === 'production' && parsed.NEXT_PHASE !== BUILD_PHASE;
  if (isProductionServer && !parsed.SITE_URL) {
    throw new Error(
      'SITE_URL is required in production. Canonical URLs and the sitemap are built from it.',
    );
  }
  const { RESEND_API_KEY: apiKey, DEMO_REQUEST_TO: to, DEMO_REQUEST_FROM: from } = parsed;
  cached = {
    isDevelopment: parsed.NODE_ENV === 'development',
    siteUrl: (parsed.SITE_URL ?? LOCAL_SITE_URL).replace(/\/+$/, ''),
    demoEmail: apiKey && to && from ? { apiKey, to, from } : undefined,
    trustProxyHops: parsed.WEBSITE_TRUST_PROXY_HOPS,
  };
  return cached;
}
