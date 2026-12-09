import { randomBytes } from 'node:crypto';
import { DodoGatewayError, type DodoGateway, type DodoGatewayFailure } from './dodo-gateway';

/**
 * The Dodo gateway for development and tests (`DODO_MODE=fake`, refused in
 * production). Nothing leaves the process. The checkout page it returns is the
 * staff app's own billing page with a fake session, so the flow can be walked
 * locally with no Dodo account; nothing is charged.
 */

const ID_BYTES = 8;
export const FAKE_CHECKOUT_PARAM = 'fake_checkout';

export interface FakeDodoGateway extends DodoGateway {
  /** Every customer created, in order. Synthetic data only. */
  readonly customers: { customerId: string; organisationId: string }[];
  /** Every checkout created, in order. */
  readonly checkouts: {
    sessionId: string;
    customerId: string;
    productId: string;
    quantity: number;
  }[];
  /** Makes the next call fail with this code. */
  failNext(failure: DodoGatewayFailure): void;
}

function fakeId(prefix: string): string {
  return `${prefix}_fake_${randomBytes(ID_BYTES).toString('hex')}`;
}

/** @returns A fake gateway with its own memory */
export function createFakeDodoGateway(): FakeDodoGateway {
  let pendingFailure: DodoGatewayFailure | null = null;
  const customers: FakeDodoGateway['customers'] = [];
  const checkouts: FakeDodoGateway['checkouts'] = [];

  function attempt<TResult>(work: () => TResult): Promise<TResult> {
    if (pendingFailure !== null) {
      const failure = pendingFailure;
      pendingFailure = null;
      return Promise.reject(new DodoGatewayError(failure));
    }
    return Promise.resolve(work());
  }

  return {
    customers,
    checkouts,
    failNext: (failure) => {
      pendingFailure = failure;
    },
    createCustomer: ({ organisationId }) =>
      attempt(() => {
        const customerId = fakeId('cus');
        customers.push({ customerId, organisationId });
        return { customerId };
      }),
    createCheckout: ({ customerId, productId, quantity, returnUrl }) =>
      attempt(() => {
        const sessionId = fakeId('cks');
        checkouts.push({ sessionId, customerId, productId, quantity });
        const url = new URL(returnUrl);
        url.searchParams.set(FAKE_CHECKOUT_PARAM, sessionId);
        return { sessionId, checkoutUrl: url.toString() };
      }),
  };
}
