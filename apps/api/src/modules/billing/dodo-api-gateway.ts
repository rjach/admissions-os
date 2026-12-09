import { z } from 'zod';
import { DODO_ORGANISATION_METADATA_KEY, DodoGatewayError, type DodoGateway } from './dodo-gateway';

/**
 * The Dodo gateway against Dodo's REST API (`DODO_MODE=test` or `live`), with
 * `fetch` from the platform. No Dodo SDK.
 *
 * Written from Dodo's documentation as read on 10 December 2026
 * (docs.dodopayments.com: API reference introduction, Create Customer,
 * Checkout Sessions). Confirmed from those pages: the two hosts, the bearer
 * key, `POST /customers` with `name`, `email` and `metadata` answering
 * `customer_id`; `POST /checkouts` with `product_cart`, `customer.customer_id`,
 * `return_url` and `metadata` answering `session_id` and `checkout_url`.
 * Unproven until a Dodo account exists: everything about the answers beyond
 * those fields.
 *
 * Nothing Dodo answers is logged or put in an error: errors carry a code and
 * the HTTP status only.
 */

export const DODO_API_ORIGINS = {
  test: 'https://test.dodopayments.com',
  live: 'https://live.dodopayments.com',
} as const;

/** The hosted checkout lives on Dodo's own domain, for example `checkout.dodopayments.com`. */
const CHECKOUT_HOST_SUFFIX = '.dodopayments.com';
const REQUEST_TIMEOUT_MS = 10_000;
const DODO_ID_PATTERN = /^[A-Za-z0-9_]{1,128}$/;
const MAX_URL_LENGTH = 2048;

const CustomerSchema = z.object({ customer_id: z.string().regex(DODO_ID_PATTERN) });
const CheckoutSchema = z.object({
  session_id: z.string().regex(DODO_ID_PATTERN),
  checkout_url: z.string().max(MAX_URL_LENGTH),
});

export interface DodoApiSettings {
  mode: keyof typeof DODO_API_ORIGINS;
  apiKey: string;
  fetch: typeof fetch;
}

/** Only an https page on Dodo's own domain is handed to the browser. */
function assertDodoCheckoutUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new DodoGatewayError('dodo_invalid_response');
  }
  if (url.protocol !== 'https:' || !url.hostname.endsWith(CHECKOUT_HOST_SUFFIX)) {
    throw new DodoGatewayError('dodo_invalid_response');
  }
  return url.toString();
}

function assertDodoId(value: string): string {
  // Our caller's input; refused before it reaches Dodo.
  if (!DODO_ID_PATTERN.test(value)) throw new DodoGatewayError('dodo_refused');
  return value;
}

/**
 * @param settings - Test or live, the API key and the platform fetch
 * @returns The gateway
 */
export function createDodoApiGateway(settings: DodoApiSettings): DodoGateway {
  const origin = DODO_API_ORIGINS[settings.mode];

  async function post<TResult>(path: string, schema: z.ZodType<TResult>, body: unknown) {
    let response: Response;
    try {
      response = await settings.fetch(new URL(path, origin), {
        method: 'POST',
        headers: {
          authorization: `Bearer ${settings.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new DodoGatewayError('dodo_unreachable');
    }
    const json: unknown = await response.json().catch(() => null);
    if (!response.ok) throw new DodoGatewayError('dodo_refused', response.status);
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new DodoGatewayError('dodo_invalid_response');
    return parsed.data;
  }

  return {
    createCustomer: async ({ name, email, organisationId }) => {
      const customer = await post('/customers', CustomerSchema, {
        name,
        email,
        metadata: { [DODO_ORGANISATION_METADATA_KEY]: organisationId },
      });
      return { customerId: customer.customer_id };
    },

    createCheckout: async ({ customerId, productId, quantity, returnUrl, organisationId }) => {
      const session = await post('/checkouts', CheckoutSchema, {
        product_cart: [{ product_id: assertDodoId(productId), quantity }],
        customer: { customer_id: assertDodoId(customerId) },
        return_url: returnUrl,
        // Assumed, not confirmed: that the session's metadata reaches the subscription. Nothing
        // relies on it; the customer's metadata is what the webhook reads.
        metadata: { [DODO_ORGANISATION_METADATA_KEY]: organisationId },
      });
      return {
        sessionId: session.session_id,
        checkoutUrl: assertDodoCheckoutUrl(session.checkout_url),
      };
    },
  };
}
