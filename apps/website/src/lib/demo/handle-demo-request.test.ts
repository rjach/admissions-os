import { describe, expect, it, vi } from 'vitest';
import { type LogEvent } from '../log';
import { FixedWindowRateLimiter } from '../rate-limit';
import { handleDemoRequest, type DemoRequestDeps } from './handle-demo-request';
import { sendPlainEmail } from './send-email';

const validFields = {
  name: 'Synthetic Person',
  email: 'nobody@synthetic.invalid',
  organisation: 'Synthetic Consultancy',
  role: 'owner',
  offices: '1',
  meeting: 'online',
  message: 'SYNTHETIC-MESSAGE-000',
};

const emailConfig = {
  apiKey: 'synthetic-key',
  to: 'team@synthetic.invalid',
  from: 'site@synthetic.invalid',
};

function makeDeps(overrides: Partial<DemoRequestDeps> = {}) {
  const logged: LogEvent[] = [];
  const deps: DemoRequestDeps = {
    limiter: new FixedWindowRateLimiter({ limit: 5, windowMs: 60_000, maxKeys: 100 }),
    emailConfig,
    send: vi.fn().mockResolvedValue({ ok: true }),
    log: (entry) => logged.push(entry),
    ...overrides,
  };
  return { deps, logged };
}

describe('handleDemoRequest', () => {
  it('sends a valid request by email and reports it sent', async () => {
    const { deps, logged } = makeDeps();
    expect(await handleDemoRequest(deps, validFields, 'client')).toEqual({ kind: 'sent' });
    expect(deps.send).toHaveBeenCalledWith(
      emailConfig,
      expect.objectContaining({ replyTo: 'nobody@synthetic.invalid' }),
    );
    expect(logged).toEqual([{ event: 'demo_request.sent' }]);
  });

  it('reports email as not configured, and logs no submitted field', async () => {
    const { deps, logged } = makeDeps({ emailConfig: undefined });
    expect(await handleDemoRequest(deps, validFields, 'client')).toEqual({
      kind: 'not_configured',
    });
    expect(deps.send).not.toHaveBeenCalled();
    expect(logged).toEqual([{ event: 'demo_request.email_not_configured' }]);
    expect(JSON.stringify(logged)).not.toMatch(/Synthetic|synthetic\.invalid|SYNTHETIC-MESSAGE/);
  });

  it('returns field errors and sends nothing for an invalid request', async () => {
    const { deps } = makeDeps();
    const outcome = await handleDemoRequest(deps, { ...validFields, email: '' }, 'client');
    expect(outcome.kind).toBe('invalid');
    expect(deps.send).not.toHaveBeenCalled();
  });

  it('looks like success to a bot that fills the honeypot, and sends nothing', async () => {
    const { deps } = makeDeps();
    const outcome = await handleDemoRequest(deps, { ...validFields, website: 'x' }, 'client');
    expect(outcome).toEqual({ kind: 'sent' });
    expect(deps.send).not.toHaveBeenCalled();
  });

  it('refuses a sender over the rate limit before reading the request', async () => {
    const { deps } = makeDeps({
      limiter: new FixedWindowRateLimiter({ limit: 1, windowMs: 60_000, maxKeys: 100 }),
    });
    await handleDemoRequest(deps, validFields, 'client');
    const outcome = await handleDemoRequest(deps, validFields, 'client');
    expect(outcome).toEqual({ kind: 'rate_limited', retryAfterSeconds: 60 });
  });

  it('reports a send failure with the status code only', async () => {
    const { deps, logged } = makeDeps({
      send: vi.fn().mockResolvedValue({ ok: false, reason: 'rejected', status: 422 }),
    });
    expect(await handleDemoRequest(deps, validFields, 'client')).toEqual({ kind: 'send_failed' });
    expect(logged).toEqual([
      { event: 'demo_request.send_failed', reason: 'rejected', status: 422 },
    ]);
  });
});

describe('sendPlainEmail', () => {
  it('posts one plain-text email to Resend with the key as a bearer token', async () => {
    const fakeFetch = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    const result = await sendPlainEmail(
      emailConfig,
      { subject: 'Subject', text: 'Body', replyTo: 'nobody@synthetic.invalid' },
      fakeFetch,
    );
    expect(result).toEqual({ ok: true });
    const [url, init] = fakeFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer synthetic-key');
    expect(JSON.parse(init.body as string)).toEqual({
      from: 'site@synthetic.invalid',
      to: ['team@synthetic.invalid'],
      reply_to: 'nobody@synthetic.invalid',
      subject: 'Subject',
      text: 'Body',
    });
  });

  it('reports a refused send with its status', async () => {
    const fakeFetch = vi.fn().mockResolvedValue(new Response('{}', { status: 403 }));
    const result = await sendPlainEmail(
      emailConfig,
      { subject: 'S', text: 'B', replyTo: 'nobody@synthetic.invalid' },
      fakeFetch,
    );
    expect(result).toEqual({ ok: false, reason: 'rejected', status: 403 });
  });

  it('reports an unreachable service when the request throws', async () => {
    const fakeFetch = vi.fn().mockRejectedValue(new TypeError('network'));
    const result = await sendPlainEmail(
      emailConfig,
      { subject: 'S', text: 'B', replyTo: 'nobody@synthetic.invalid' },
      fakeFetch,
    );
    expect(result).toEqual({ ok: false, reason: 'unreachable' });
  });
});
