import { describe, expect, it, vi } from 'vitest';
import { createDodoApiGateway } from './dodo-api-gateway';

const API_KEY = 'synthetic-dodo-key-000';
const ORG = 'aaaaaaaaaaaaaaaaaaaaaaaa';

function gatewayAnswering(status: number, body: unknown) {
  const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  return { fetch, gateway: createDodoApiGateway({ mode: 'test', apiKey: API_KEY, fetch }) };
}

const checkoutInput = {
  customerId: 'cus_synthetic_000',
  productId: 'pdt_synthetic_000',
  quantity: 2,
  returnUrl: 'http://localhost:5173/settings/billing',
  organisationId: ORG,
};

describe('the Dodo API gateway', () => {
  it('creates a customer on the test host with our organisation in its metadata', async () => {
    const { fetch, gateway } = gatewayAnswering(200, { customer_id: 'cus_synthetic_000' });
    await expect(
      gateway.createCustomer({
        name: 'Synthetic',
        email: 'owner@synthetic.invalid',
        organisationId: ORG,
      }),
    ).resolves.toEqual({ customerId: 'cus_synthetic_000' });
    const [url, init] = fetch.mock.calls[0] as [URL, RequestInit];
    expect(url.toString()).toBe('https://test.dodopayments.com/customers');
    expect(init.headers).toMatchObject({ authorization: `Bearer ${API_KEY}` });
    expect(JSON.parse(init.body as string)).toMatchObject({ metadata: { aos_org_id: ORG } });
  });

  it('returns a checkout page on Dodo’s domain', async () => {
    const { gateway } = gatewayAnswering(200, {
      session_id: 'cks_synthetic_000',
      checkout_url: 'https://test.checkout.dodopayments.com/session/cks_synthetic_000',
    });
    await expect(gateway.createCheckout(checkoutInput)).resolves.toMatchObject({
      checkoutUrl: 'https://test.checkout.dodopayments.com/session/cks_synthetic_000',
    });
  });

  it.each([
    'https://dodopayments.com.synthetic.invalid/session',
    'http://checkout.dodopayments.com/session',
    'javascript:alert(1)',
  ])('refuses a checkout page elsewhere: %s', async (checkoutUrl) => {
    const { gateway } = gatewayAnswering(200, {
      session_id: 'cks_synthetic_000',
      checkout_url: checkoutUrl,
    });
    await expect(gateway.createCheckout(checkoutInput)).rejects.toMatchObject({
      failure: 'dodo_invalid_response',
    });
  });

  it('reports a refusal with its status and nothing Dodo said', async () => {
    const { gateway } = gatewayAnswering(401, { message: 'synthetic detail' });
    const error: unknown = await gateway
      .createCheckout(checkoutInput)
      .catch((caught: unknown) => caught);
    expect(error).toMatchObject({ failure: 'dodo_refused', httpStatus: 401 });
    expect(String(error)).not.toContain('synthetic detail');
  });

  it('reports a network failure as unreachable', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('network'));
    const gateway = createDodoApiGateway({ mode: 'live', apiKey: API_KEY, fetch });
    await expect(gateway.createCheckout(checkoutInput)).rejects.toMatchObject({
      failure: 'dodo_unreachable',
    });
  });
});
