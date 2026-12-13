import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SYNTHETIC } from '../../test/synthetic';
import {
  createFileCodeSender,
  PORTAL_CODE_FILE_NAME,
  portalCodeSenderFor,
} from './portal-code-sender';

const NOW = new Date('2026-12-08T10:00:00.000Z');
let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'aos-portal-codes-test-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('the file code sender', () => {
  it('writes the account, the code and the time, and never the email', async () => {
    const sender = createFileCodeSender(directory, () => NOW);
    await sender.send({
      orgId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
      accountId: 'bbbbbbbbbbbbbbbbbbbbbbbb',
      email: SYNTHETIC.email,
      code: '123456',
    });
    const written = await readFile(join(directory, PORTAL_CODE_FILE_NAME), 'utf8');
    expect(JSON.parse(written.trim())).toEqual({
      accountId: 'bbbbbbbbbbbbbbbbbbbbbbbb',
      code: '123456',
      at: NOW.toISOString(),
    });
    expect(written).not.toContain(SYNTHETIC.email);
  });
});

describe('portalCodeSenderFor', () => {
  const options = { directory: tmpdir(), clock: () => NOW };

  it('has no sender when delivery is none', () => {
    expect(portalCodeSenderFor('none', { ...options, nodeEnv: 'development' })).toBeNull();
  });

  it('refuses the file sender in production', () => {
    expect(() => portalCodeSenderFor('file', { ...options, nodeEnv: 'production' })).toThrow();
  });

  it('gives the file sender in development', () => {
    expect(portalCodeSenderFor('file', { ...options, nodeEnv: 'development' })).not.toBeNull();
  });

  it('refuses real delivery outside production', () => {
    expect(() => portalCodeSenderFor('resend', { ...options, nodeEnv: 'test' })).toThrow();
  });

  it('sends a code through Resend with a hashed stable idempotency key', async () => {
    const fetchImpl: typeof fetch = vi.fn(() =>
      Promise.resolve(new Response('{"id":"synthetic"}', { status: 200 })),
    );
    const sender = portalCodeSenderFor('resend', {
      ...options,
      nodeEnv: 'production',
      resend: { apiKey: 're_synthetic', from: 'codes@synthetic.invalid', fetch: fetchImpl },
    });
    if (!sender) throw new Error('Expected the production sender');
    const message = {
      orgId: 'org',
      accountId: 'account',
      email: SYNTHETIC.email,
      code: '123456',
      expiresAt: NOW,
    };
    await sender.send(message);
    await sender.send(message);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const first = vi.mocked(fetchImpl).mock.calls.at(0)?.[1];
    const second = vi.mocked(fetchImpl).mock.calls.at(1)?.[1];
    if (!first || !second) throw new Error('Expected two requests');
    expect((first.headers as Record<string, string>)['Idempotency-Key']).toBe(
      (second.headers as Record<string, string>)['Idempotency-Key'],
    );
    expect((first.headers as Record<string, string>)['Idempotency-Key']).not.toContain('123456');
    expect(first.body).toContain('123456');
    await sender.send({ ...message, expiresAt: new Date(NOW.getTime() + 60_000) });
    const third = vi.mocked(fetchImpl).mock.calls.at(2)?.[1];
    expect((third?.headers as Record<string, string> | undefined)?.['Idempotency-Key']).not.toBe(
      (first.headers as Record<string, string>)['Idempotency-Key'],
    );
  });

  it('fails closed on a rejected send and does not expose the response body', async () => {
    const sender = portalCodeSenderFor('resend', {
      ...options,
      nodeEnv: 'production',
      resend: {
        apiKey: 're_synthetic',
        from: 'codes@synthetic.invalid',
        fetch: vi.fn(() => Promise.resolve(new Response(SYNTHETIC.email, { status: 503 }))),
      },
    });
    if (!sender) throw new Error('Expected the production sender');
    await expect(
      sender.send({ orgId: 'org', accountId: 'account', email: SYNTHETIC.email, code: '123456' }),
    ).rejects.toMatchObject({ message: 'Portal code delivery failed', definite: false });
  });

  it('classifies a 4xx rejection as definite so its code slot can be restored', async () => {
    const sender = portalCodeSenderFor('resend', {
      ...options,
      nodeEnv: 'production',
      resend: {
        apiKey: 're_synthetic',
        from: 'codes@synthetic.invalid',
        fetch: vi.fn(() => Promise.resolve(new Response(SYNTHETIC.email, { status: 400 }))),
      },
    });
    if (!sender) throw new Error('Expected the production sender');
    await expect(
      sender.send({ orgId: 'org', accountId: 'account', email: SYNTHETIC.email, code: '123456' }),
    ).rejects.toMatchObject({ message: 'Portal code delivery failed', definite: true });
  });

  it('retries a transient outage with the same key, then reports accepted delivery', async () => {
    const fetchImpl: typeof fetch = vi
      .fn()
      .mockRejectedValueOnce(new Error('synthetic timeout'))
      .mockResolvedValueOnce(new Response('{"id":"synthetic"}', { status: 200 }));
    const sender = portalCodeSenderFor('resend', {
      ...options,
      nodeEnv: 'production',
      resend: { apiKey: 're_synthetic', from: 'codes@synthetic.invalid', fetch: fetchImpl },
    });
    if (!sender) throw new Error('Expected the production sender');
    await sender.send({
      orgId: 'org',
      accountId: 'account',
      email: SYNTHETIC.email,
      code: '123456',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const first = vi.mocked(fetchImpl).mock.calls.at(0)?.[1]?.headers as
      Record<string, string> | undefined;
    const second = vi.mocked(fetchImpl).mock.calls.at(1)?.[1]?.headers as
      Record<string, string> | undefined;
    expect(first?.['Idempotency-Key']).toBe(second?.['Idempotency-Key']);
  });
});
