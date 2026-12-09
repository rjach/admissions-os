/**
 * What Admissions OS asks of Dodo Payments, our merchant of record outside
 * Nepal (ADR-0005, Release 1 area 11). One interface, two implementations:
 * Dodo's REST API (`dodo-api-gateway.ts`) and an in-memory fake
 * (`fake-dodo-gateway.ts`), as for WhatsApp. Only this module talks to Dodo.
 *
 * Built against the fake: Dodo is off in production until Dodo has accepted
 * the business in writing and the keys exist (research/integrations-research.md, section 2).
 */

/**
 * The key, in the customer's metadata, that names our organisation. We set it
 * when we create the customer; Dodo sends it back on every subscription and
 * payment event (`data.customer.metadata`).
 */
export const DODO_ORGANISATION_METADATA_KEY = 'aos_org_id';

/** Why a call to Dodo failed. A plain code: safe to store on a job and to log. */
export const DODO_GATEWAY_FAILURES = [
  // Dodo answered with an error (bad key, unknown product, refused customer).
  'dodo_refused',
  // No answer in time, or the network failed. Worth another try.
  'dodo_unreachable',
  // Dodo answered something we do not understand. Usually an API change.
  'dodo_invalid_response',
] as const;
export type DodoGatewayFailure = (typeof DODO_GATEWAY_FAILURES)[number];

/** A failed call to Dodo. Carries a code and the HTTP status, never a response body. */
export class DodoGatewayError extends Error {
  readonly failure: DodoGatewayFailure;
  readonly httpStatus: number | null;

  constructor(failure: DodoGatewayFailure, httpStatus: number | null = null) {
    super(`Dodo gateway call failed: ${failure}`);
    this.name = 'DodoGatewayError';
    this.failure = failure;
    this.httpStatus = httpStatus;
  }
}

export interface DodoGateway {
  /**
   * Creates the customer an organisation pays as, with our organisation ID in its metadata.
   *
   * @param input.name - The organisation's name
   * @param input.email - The billing contact: the owner who asked for the checkout
   * @throws DodoGatewayError
   */
  createCustomer(input: {
    name: string;
    email: string;
    organisationId: string;
  }): Promise<{ customerId: string }>;
  /**
   * Creates a hosted checkout for one subscription product, for an existing customer.
   *
   * @param input.quantity - Units billed: the organisation's open branches
   * @param input.returnUrl - Where Dodo sends the browser afterwards: the staff app's billing page
   * @returns Dodo's session and its single-use page
   * @throws DodoGatewayError
   */
  createCheckout(input: {
    customerId: string;
    productId: string;
    quantity: number;
    returnUrl: string;
    organisationId: string;
  }): Promise<{ sessionId: string; checkoutUrl: string }>;
}
