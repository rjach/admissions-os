import { describe, expect, it, vi } from 'vitest';
import { SYNTHETIC } from '../../test/synthetic';
import {
  adminSignInAlertEmail,
  createResendEmailSender,
  portalInviteEmail,
  staffInviteEmail,
} from './resend-email';

const KEY = 're_synthetic';
const FROM = 'notifications@synthetic.invalid';
const LINK = 'https://synthetic.invalid/accept#token=synthetic-token';

describe('Resend transactional email', () => {
  it('sends one plain-text invite and hashes its delivery key', async () => {
    const fetchImpl: typeof fetch = vi.fn(() =>
      Promise.resolve(new Response('{}', { status: 200 })),
    );
    const sender = createResendEmailSender({ apiKey: KEY, from: FROM, fetch: fetchImpl });
    const email = staffInviteEmail(SYNTHETIC.email, LINK);
    expect(await sender.send(email)).toBe('accepted');
    const request = vi.mocked(fetchImpl).mock.calls.at(0)?.[1];
    if (!request || typeof request.body !== 'string') throw new Error('Expected email request');
    expect(request.body).toContain(LINK);
    const headers = request.headers as Record<string, string>;
    expect(headers['Idempotency-Key']).not.toContain('synthetic-token');
    expect(headers['Idempotency-Key']).not.toContain(SYNTHETIC.email);
    expect(request.body).not.toContain(SYNTHETIC.studentName);
  });

  it('retries a timeout with the same key and reports acceptance', async () => {
    const fetchImpl: typeof fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('synthetic timeout'))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    const sender = createResendEmailSender({ apiKey: KEY, from: FROM, fetch: fetchImpl });
    expect(await sender.send(portalInviteEmail(SYNTHETIC.email, LINK))).toBe('accepted');
    const first = vi.mocked(fetchImpl).mock.calls.at(0)?.[1]?.headers as
      Record<string, string> | undefined;
    const second = vi.mocked(fetchImpl).mock.calls.at(1)?.[1]?.headers as
      Record<string, string> | undefined;
    expect(first?.['Idempotency-Key']).toBe(second?.['Idempotency-Key']);
  });

  it('distinguishes rejection from uncertain outage', async () => {
    const rejected = createResendEmailSender({
      apiKey: KEY,
      from: FROM,
      fetch: vi.fn(() => Promise.resolve(new Response('{}', { status: 400 }))),
    });
    const unknown = createResendEmailSender({
      apiKey: KEY,
      from: FROM,
      fetch: vi.fn(() => Promise.reject(new Error('synthetic outage'))),
    });
    const email = staffInviteEmail(SYNTHETIC.email, LINK);
    expect(await rejected.send(email)).toBe('rejected');
    expect(await unknown.send(email)).toBe('unknown');
  });

  it('includes bounded sign-in context without credentials', () => {
    const alert = adminSignInAlertEmail(
      SYNTHETIC.email,
      'aaaaaaaaaaaaaaaaaaaaaaaa',
      new Date('2026-12-12T12:00:00.000Z'),
      'request-synthetic',
      { clientAddress: '192.0.2.1', userAgent: 'Synthetic Browser' },
    );
    expect(alert.text).toContain('2026-12-12T12:00:00.000Z');
    expect(alert.text).not.toContain(SYNTHETIC.email);
    expect(alert.text).toContain('192.0.2.1');
    expect(alert.text).toContain('Synthetic Browser');
    expect(alert.deliveryKey).toContain('request-synthetic');
  });
});

describe('Resend refusals', () => {
  const senderFor = (...statuses: number[]) => {
    const fetchImpl = vi.fn<typeof fetch>();
    for (const status of statuses) fetchImpl.mockResolvedValueOnce(new Response('{}', { status }));
    const onNotAccepted = vi.fn();
    const wait = vi.fn(() => Promise.resolve());
    const sender = createResendEmailSender({
      apiKey: KEY,
      from: FROM,
      fetch: fetchImpl,
      onNotAccepted,
      wait,
    });
    return { sender, onNotAccepted, wait };
  };
  const email = staffInviteEmail(SYNTHETIC.email, LINK);

  it('treats a key still in flight as uncertain, not rejected', async () => {
    const { sender, onNotAccepted } = senderFor(409, 409);
    expect(await sender.send(email)).toBe('unknown');
    expect(onNotAccepted).toHaveBeenCalledExactlyOnceWith('unknown');
  });

  it('pauses before retrying a rate limit', async () => {
    const { sender, onNotAccepted, wait } = senderFor(429, 200);
    expect(await sender.send(email)).toBe('accepted');
    expect(wait).toHaveBeenCalledOnce();
    expect(onNotAccepted).not.toHaveBeenCalled();
  });
});
