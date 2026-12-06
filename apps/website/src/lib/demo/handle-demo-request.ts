import { type LogEvent } from '../log';
import { type FixedWindowRateLimiter } from '../rate-limit';
import { type DemoRequest, demoRequestEmail, parseDemoRequest } from './demo-request';
import { type EmailConfig, type SendResult, type PlainEmail } from './send-email';

export type DemoOutcome =
  | { kind: 'sent' }
  | { kind: 'invalid'; fieldErrors: Partial<Record<keyof DemoRequest, string>> }
  | { kind: 'rate_limited'; retryAfterSeconds: number }
  | { kind: 'not_configured' }
  | { kind: 'send_failed' };

export interface DemoRequestDeps {
  limiter: FixedWindowRateLimiter;
  emailConfig: EmailConfig | undefined;
  send: (config: EmailConfig, email: PlainEmail) => Promise<SendResult>;
  log: (entry: LogEvent) => void;
}

/**
 * Handles one demo request: rate limit, validate, then email it. Nothing is stored.
 * A honeypot hit looks like success to the sender and sends nothing.
 *
 * @param deps - limiter, email settings, sender and log
 * @param fields - the submitted text fields
 * @param clientKey - the rate-limit key for the sender (their address, or "unknown")
 * @returns what happened, for the route to turn into a response
 */
export async function handleDemoRequest(
  deps: DemoRequestDeps,
  fields: Record<string, string>,
  clientKey: string,
): Promise<DemoOutcome> {
  const decision = deps.limiter.hit(clientKey);
  if (!decision.allowed) {
    deps.log({ event: 'demo_request.rate_limited' });
    return { kind: 'rate_limited', retryAfterSeconds: decision.retryAfterSeconds };
  }

  const parsed = parseDemoRequest(fields);
  if (parsed.kind === 'honeypot') {
    deps.log({ event: 'demo_request.honeypot' });
    return { kind: 'sent' };
  }
  if (parsed.kind === 'invalid') return { kind: 'invalid', fieldErrors: parsed.fieldErrors };

  if (!deps.emailConfig) {
    deps.log({ event: 'demo_request.email_not_configured' });
    return { kind: 'not_configured' };
  }

  const email = demoRequestEmail(parsed.request);
  const result = await deps.send(deps.emailConfig, { ...email, replyTo: parsed.request.email });
  if (!result.ok) {
    deps.log({
      event: 'demo_request.send_failed',
      reason: result.reason,
      ...(result.reason === 'rejected' ? { status: result.status } : {}),
    });
    return { kind: 'send_failed' };
  }
  deps.log({ event: 'demo_request.sent' });
  return { kind: 'sent' };
}
