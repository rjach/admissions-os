import { describe, expect, it, vi } from 'vitest';
import { createMetaGraphGateway } from './meta-graph-gateway';
import { WhatsAppGatewayError } from './whatsapp-gateway';

const APP_SECRET = 'synthetic-app-secret-0000';
const TOKEN = 'synthetic-business-token-000';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function gatewayWith(...responses: (Response | Error)[]) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const response of responses) {
    if (response instanceof Error) fetchMock.mockRejectedValueOnce(response);
    else fetchMock.mockResolvedValueOnce(response);
  }
  const gateway = createMetaGraphGateway({
    appId: '1000000000000001',
    appSecret: APP_SECRET,
    configId: '2000000000000002',
    graphVersion: 'v23.0',
    fetch: fetchMock,
  });
  return { gateway, fetchMock };
}

function requestOf(fetchMock: ReturnType<typeof vi.fn<typeof fetch>>, index: number) {
  const [url, init] = fetchMock.mock.calls[index] ?? [];
  if (!(url instanceof URL)) throw new Error('expected a URL');
  return { url, init: init ?? {} };
}

describe('Meta Graph gateway', () => {
  it('builds the Embedded Signup dialog URL with the state and configuration', () => {
    const { gateway } = gatewayWith();
    const url = new URL(
      gateway.dialogUrl({ state: 'synthetic-state', redirectUri: 'https://web.invalid/cb' }),
    );
    expect(url.origin).toBe('https://www.facebook.com');
    expect(url.searchParams.get('state')).toBe('synthetic-state');
    expect(url.searchParams.get('config_id')).toBe('2000000000000002');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.toString()).not.toContain(APP_SECRET);
  });

  it('exchanges a code for the business token', async () => {
    const { gateway, fetchMock } = gatewayWith(jsonResponse(200, { access_token: TOKEN }));
    const result = await gateway.exchangeCode({
      code: 'synthetic-code',
      redirectUri: 'https://web.invalid/cb',
    });
    expect(result.accessToken).toBe(TOKEN);
    const { url } = requestOf(fetchMock, 0);
    expect(url.pathname).toBe('/v23.0/oauth/access_token');
    expect(url.searchParams.get('code')).toBe('synthetic-code');
  });

  it('lists the numbers of each WABA the token was granted, with the token in a header', async () => {
    const { gateway, fetchMock } = gatewayWith(
      jsonResponse(200, {
        data: {
          granular_scopes: [
            { scope: 'whatsapp_business_management', target_ids: ['300000000000003'] },
            { scope: 'whatsapp_business_messaging', target_ids: ['300000000000003'] },
          ],
        },
      }),
      jsonResponse(200, {
        data: [{ id: '400000000000004', display_phone_number: '+000 0000', verified_name: 'X' }],
      }),
    );
    const numbers = await gateway.listNumbers(TOKEN);
    expect(numbers).toEqual([
      {
        wabaId: '300000000000003',
        phoneNumberId: '400000000000004',
        displayNumber: '+000 0000',
        verifiedName: 'X',
      },
    ]);
    const second = requestOf(fetchMock, 1);
    expect(second.url.pathname).toBe('/v23.0/300000000000003/phone_numbers');
    expect(second.url.toString()).not.toContain(TOKEN);
    expect(second.init.headers).toMatchObject({ authorization: `Bearer ${TOKEN}` });
  });

  it('subscribes the app with the override callback URL and verify token', async () => {
    const { gateway, fetchMock } = gatewayWith(jsonResponse(200, { success: true }));
    await gateway.subscribeApp({
      accessToken: TOKEN,
      wabaId: '300000000000003',
      callbackUrl: 'https://api.invalid/api/webhooks/whatsapp/aaaaaaaaaaaaaaaaaaaaaaaa',
      verifyToken: 'synthetic-verify-token',
    });
    const { url, init } = requestOf(fetchMock, 0);
    expect(url.pathname).toBe('/v23.0/300000000000003/subscribed_apps');
    expect(JSON.parse(init.body as string)).toEqual({
      override_callback_uri: 'https://api.invalid/api/webhooks/whatsapp/aaaaaaaaaaaaaaaaaaaaaaaa',
      verify_token: 'synthetic-verify-token',
    });
  });

  it('sends a text and returns Meta’s message ID', async () => {
    const { gateway } = gatewayWith(jsonResponse(200, { messages: [{ id: 'wamid.synthetic' }] }));
    const sent = await gateway.sendText({
      accessToken: TOKEN,
      phoneNumberId: '400000000000004',
      to: '9770000000000',
      text: 'Synthetic reply',
    });
    expect(sent.metaMessageId).toBe('wamid.synthetic');
  });

  it('maps template categories and statuses it does not know to other', async () => {
    const { gateway } = gatewayWith(
      jsonResponse(200, {
        data: [
          { name: 'a', language: 'en_US', category: 'UTILITY', status: 'APPROVED' },
          { name: 'b', language: 'en_US', category: 'NEW_KIND', status: 'IN_APPEAL' },
        ],
      }),
    );
    const templates = await gateway.listTemplates({
      accessToken: TOKEN,
      wabaId: '300000000000003',
    });
    expect(templates.map((template) => [template.category, template.status])).toEqual([
      ['utility', 'approved'],
      ['other', 'other'],
    ]);
  });

  it('reads each template’s body text and counts its positional variables', async () => {
    const { gateway } = gatewayWith(
      jsonResponse(200, {
        data: [
          {
            name: 'a',
            language: 'en_US',
            category: 'UTILITY',
            status: 'APPROVED',
            components: [
              { type: 'HEADER', text: 'Synthetic header {{1}}' },
              { type: 'BODY', text: 'Hello {{1}}, your {{2}} is due. {{1}} again.' },
            ],
          },
          { name: 'b', language: 'en_US', category: 'UTILITY', status: 'APPROVED' },
        ],
      }),
    );
    const templates = await gateway.listTemplates({
      accessToken: TOKEN,
      wabaId: '300000000000003',
    });
    expect(templates.map((template) => [template.bodyText, template.parameterCount])).toEqual([
      ['Hello {{1}}, your {{2}} is due. {{1}} again.', 2],
      [null, 0],
    ]);
  });

  it('sends a template’s variables as body text parameters, in order', async () => {
    const { gateway, fetchMock } = gatewayWith(
      jsonResponse(200, { messages: [{ id: 'wamid.synthetic' }] }),
    );
    await gateway.sendTemplate({
      accessToken: TOKEN,
      phoneNumberId: '400000000000004',
      to: '9770000000000',
      templateName: 'synthetic_follow_up',
      language: 'en_US',
      parameters: ['Synthetic', 'fee'],
    });
    const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({
      type: 'template',
      template: {
        name: 'synthetic_follow_up',
        language: { code: 'en_US' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'Synthetic' },
              { type: 'text', text: 'fee' },
            ],
          },
        ],
      },
    });
  });

  it('sends a template without variables with no components', async () => {
    const { gateway, fetchMock } = gatewayWith(
      jsonResponse(200, { messages: [{ id: 'wamid.synthetic' }] }),
    );
    await gateway.sendTemplate({
      accessToken: TOKEN,
      phoneNumberId: '400000000000004',
      to: '9770000000000',
      templateName: 'synthetic_plain',
      language: 'en_US',
      parameters: [],
    });
    const [, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    const body = JSON.parse(init.body as string) as { template: Record<string, unknown> };
    expect(body.template).not.toHaveProperty('components');
  });

  it('reports Meta’s error code and never its message', async () => {
    const { gateway } = gatewayWith(
      jsonResponse(400, { error: { code: 100, message: 'Synthetic detail SYNTHETIC-PHONE-000' } }),
    );
    const failure = await gateway
      .exchangeCode({ code: 'x', redirectUri: 'https://web.invalid/cb' })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(WhatsAppGatewayError);
    expect(failure).toMatchObject({ failure: 'meta_refused', metaErrorCode: 100 });
    expect(String(failure)).not.toContain('SYNTHETIC-PHONE-000');
  });

  it('reports a network failure as unreachable', async () => {
    const { gateway } = gatewayWith(new TypeError('fetch failed'));
    await expect(gateway.listNumbers(TOKEN)).rejects.toMatchObject({ failure: 'meta_unreachable' });
  });

  it('reports an answer it does not understand as invalid', async () => {
    const { gateway } = gatewayWith(jsonResponse(200, { unexpected: true }));
    await expect(
      gateway.exchangeCode({ code: 'x', redirectUri: 'https://web.invalid/cb' }),
    ).rejects.toMatchObject({ failure: 'meta_invalid_response' });
  });

  it('refuses a recipient that is not a WhatsApp ID before calling Meta', async () => {
    const { gateway, fetchMock } = gatewayWith();
    await expect(
      gateway.sendText({
        accessToken: TOKEN,
        phoneNumberId: '400000000000004',
        to: '../me',
        text: 'Synthetic',
      }),
    ).rejects.toMatchObject({ failure: 'meta_refused' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
