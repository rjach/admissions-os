import { NextResponse, type NextRequest } from 'next/server';
import { websiteEnv } from '@/config/env';
import { handleDemoRequest, type DemoOutcome } from '@/lib/demo/handle-demo-request';
import { sendPlainEmail } from '@/lib/demo/send-email';
import { log } from '@/lib/log';
import { clientAddress, FixedWindowRateLimiter } from '@/lib/rate-limit';

const MAX_BODY_BYTES = 16 * 1024;
const RATE_LIMIT = { limit: 5, windowMs: 10 * 60 * 1000, maxKeys: 10_000 };

// One limiter per server process. It resets on restart (see FixedWindowRateLimiter).
const limiter = new FixedWindowRateLimiter(RATE_LIMIT);

const HTTP_STATUS: Record<DemoOutcome['kind'], number> = {
  sent: 200,
  invalid: 422,
  rate_limited: 429,
  not_configured: 503,
  send_failed: 502,
};

function wantsJson(request: NextRequest): boolean {
  return request.headers.get('accept')?.includes('application/json') ?? false;
}

/** A cross-site form post is refused: the form lives on this site only. */
function isCrossSite(request: NextRequest, siteUrl: string): boolean {
  const origin = request.headers.get('origin');
  if (origin) return origin !== new URL(siteUrl).origin && origin !== request.nextUrl.origin;
  return request.headers.get('sec-fetch-site') === 'cross-site';
}

/** Text fields only. A file in the form makes the request invalid rather than being read. */
function textFields(form: FormData): Record<string, string> | undefined {
  const fields: Record<string, string> = {};
  for (const [name, value] of form.entries()) {
    if (typeof value !== 'string') return undefined;
    fields[name] = value;
  }
  return fields;
}

/**
 * Reads the body up to a limit, whatever Content-Length claims, so a large or chunked body
 * cannot fill memory.
 *
 * @returns the bytes, or undefined when the body is over the limit
 */
async function readLimitedBody(
  request: NextRequest,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer> | undefined> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function parseFormFields(
  body: Uint8Array<ArrayBuffer>,
  contentType: string | null,
): Promise<Record<string, string> | undefined> {
  if (!contentType) return undefined;
  try {
    const form = await new Response(body, { headers: { 'content-type': contentType } }).formData();
    return textFields(form);
  } catch {
    return undefined;
  }
}

function respond(request: NextRequest, outcome: DemoOutcome, siteUrl: string): NextResponse {
  const status = outcome.kind === 'sent' ? undefined : outcome.kind;
  if (wantsJson(request)) {
    const response = NextResponse.json(
      {
        ok: outcome.kind === 'sent',
        ...(status ? { status } : {}),
        ...(outcome.kind === 'invalid' ? { fieldErrors: outcome.fieldErrors } : {}),
      },
      { status: HTTP_STATUS[outcome.kind] },
    );
    if (outcome.kind === 'rate_limited') {
      response.headers.set('Retry-After', String(outcome.retryAfterSeconds));
    }
    return response;
  }
  // Without JavaScript: back to a page, never echoing what was typed.
  const target = status ? `/demo?status=${status}` : '/demo/sent';
  return NextResponse.redirect(new URL(target, siteUrl), 303);
}

export async function POST(request: NextRequest) {
  const env = websiteEnv();
  if (isCrossSite(request, env.siteUrl)) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }
  const body = await readLimitedBody(request, MAX_BODY_BYTES);
  if (!body) return NextResponse.json({ ok: false }, { status: 413 });

  const fields = await parseFormFields(body, request.headers.get('content-type'));
  if (!fields) return respond(request, { kind: 'invalid', fieldErrors: {} }, env.siteUrl);

  const outcome = await handleDemoRequest(
    {
      limiter,
      emailConfig: env.demoEmail,
      send: (config, email) => sendPlainEmail(config, email),
      log: (entry) => {
        log(entry);
      },
    },
    fields,
    clientAddress(request.headers.get('x-forwarded-for'), env.trustProxyHops),
  );
  return respond(request, outcome, env.siteUrl);
}
