import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createWhatsAppSetup, webhookCallbackUrl } from './whatsapp-setup';

const base = {
  WEB_ORIGIN: 'http://localhost:5173',
  PORT: 4000,
  WHATSAPP_APP_SECRET: 'synthetic-app-secret-0000',
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: 'synthetic-verify-token-0000',
  WHATSAPP_TOKEN_KEY: randomBytes(32),
};

describe('createWhatsAppSetup', () => {
  it('is off when configuration says so, and needs no secret', () => {
    expect(createWhatsAppSetup({ ...base, WHATSAPP_MODE: 'off' }, fetch)).toEqual({ mode: 'off' });
  });

  it('uses the fake with the local API as callback origin by default', () => {
    const setup = createWhatsAppSetup({ ...base, WHATSAPP_MODE: 'fake' }, fetch);
    expect(setup).toMatchObject({
      mode: 'fake',
      callbackOrigin: 'http://localhost:4000',
      redirectUri: 'http://localhost:5173/settings/whatsapp/callback',
    });
  });

  it('builds the Graph gateway in meta mode and calls nothing at start-up', () => {
    const fetchMock = vi.fn<typeof fetch>();
    const setup = createWhatsAppSetup(
      {
        ...base,
        WHATSAPP_MODE: 'meta',
        WHATSAPP_APP_ID: '1000000000000001',
        WHATSAPP_CONFIG_ID: '2000000000000002',
        WHATSAPP_GRAPH_VERSION: 'v23.0',
        PUBLIC_API_ORIGIN: 'https://api.synthetic.invalid',
      },
      fetchMock,
    );
    expect(setup).toMatchObject({ mode: 'meta', callbackOrigin: 'https://api.synthetic.invalid' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses meta mode without its Meta settings', () => {
    expect(() => createWhatsAppSetup({ ...base, WHATSAPP_MODE: 'meta' }, fetch)).toThrow(/meta/);
  });
});

describe('webhookCallbackUrl', () => {
  it('names the organisation in the webhook path', () => {
    expect(webhookCallbackUrl('https://api.synthetic.invalid', 'aaaaaaaaaaaaaaaaaaaaaaaa')).toBe(
      'https://api.synthetic.invalid/api/webhooks/whatsapp/aaaaaaaaaaaaaaaaaaaaaaaa',
    );
  });
});
