import { BillingCheckoutRequestSchema } from '@aos/shared';
import { apiRequest } from './api-client';

/**
 * Asks for a card payment page on Dodo for the organisation's plan. The API
 * prepares it in the background; the page then asks until it is ready.
 * POSTs that take no input send {} because the API refuses an empty JSON body.
 */
export function requestCardCheckout() {
  return apiRequest('/billing/checkout', BillingCheckoutRequestSchema, {
    method: 'POST',
    body: {},
  });
}
