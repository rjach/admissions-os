import { describe, expect, it } from 'vitest';
import { createFakeWhatsAppGateway, fakeNumberForCode } from './fake-whatsapp-gateway';

const REDIRECT = 'http://localhost:5173/settings/whatsapp/callback';

describe('fake WhatsApp gateway', () => {
  it('sends the dialog straight back to the callback with a code and the state', () => {
    const url = new URL(
      createFakeWhatsAppGateway().dialogUrl({ state: 'synthetic', redirectUri: REDIRECT }),
    );
    expect(`${url.origin}${url.pathname}`).toBe(REDIRECT);
    expect(url.searchParams.get('state')).toBe('synthetic');
    expect(url.searchParams.get('code')).toMatch(/^fake-code-/);
  });

  it('connects a different number for each code', async () => {
    const gateway = createFakeWhatsAppGateway();
    const first = await gateway.exchangeCode({ code: 'fake-code-a', redirectUri: REDIRECT });
    const second = await gateway.exchangeCode({ code: 'fake-code-b', redirectUri: REDIRECT });
    const [numberA] = await gateway.listNumbers(first.accessToken);
    const [numberB] = await gateway.listNumbers(second.accessToken);
    expect(numberA).toEqual(fakeNumberForCode('fake-code-a'));
    expect(numberA?.phoneNumberId).not.toBe(numberB?.phoneNumberId);
  });

  it('refuses a code it did not issue', async () => {
    await expect(
      createFakeWhatsAppGateway().exchangeCode({ code: 'other', redirectUri: REDIRECT }),
    ).rejects.toMatchObject({ failure: 'meta_refused' });
  });

  it('fails the next call when asked', async () => {
    const gateway = createFakeWhatsAppGateway();
    gateway.failNext('meta_unreachable');
    await expect(
      gateway.exchangeCode({ code: 'fake-code-a', redirectUri: REDIRECT }),
    ).rejects.toMatchObject({ failure: 'meta_unreachable' });
    await expect(
      gateway.exchangeCode({ code: 'fake-code-a', redirectUri: REDIRECT }),
    ).resolves.toBeDefined();
  });
});
