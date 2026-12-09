import { z } from 'zod';
import type { Clock } from '../../platform/auth/session';
import type { RegisteredRoute } from '../../platform/http/route';
import { signedAccountWebhookRoute } from '../../platform/http/webhook-route';
import {
  DODO_ID_HEADER,
  DODO_SIGNATURE_HEADER,
  DODO_TIMESTAMP_HEADER,
  verifyDodoSignature,
} from './dodo-signature';
import type { DodoSetup } from './dodo-setup';
import { organisationInDodoEvent, receiveDodoEvent } from './dodo-webhook';

/**
 * Dodo's webhook: one URL for every organisation, `/api/webhooks/dodo`.
 *
 * Every signed delivery is answered 200, including repeats and events for a
 * customer that is not the organisation's own: any other answer makes Dodo
 * retry an event we will never accept. Only a bad or stale signature is refused.
 */

const WEBHOOK_URL = '/webhooks/dodo';
/** A subscription or payment event is a few kilobytes; this bounds what we hash and parse. */
const WEBHOOK_BODY_LIMIT_BYTES = 256 * 1024;
const WEBHOOK_RATE_LIMIT = { max: 600, timeWindow: '1 minute' };

const ReceivedSchema = z.object({ received: z.literal(true) });
const RECEIVED = { received: true as const };

export interface DodoWebhookDependencies {
  setup: DodoSetup;
  clock: Clock;
}

/** @returns The delivery route, for routes.ts */
export function dodoWebhookRoutes({ setup, clock }: DodoWebhookDependencies): RegisteredRoute[] {
  return [
    signedAccountWebhookRoute({
      url: WEBHOOK_URL,
      bodyLimitBytes: WEBHOOK_BODY_LIMIT_BYTES,
      rateLimit: WEBHOOK_RATE_LIMIT,
      // With Dodo off there is no key to check against, so nothing is accepted.
      verifySignature: (rawBody, header) =>
        setup.mode !== 'off' &&
        verifyDodoSignature(
          rawBody,
          {
            id: header(DODO_ID_HEADER),
            timestamp: header(DODO_TIMESTAMP_HEADER),
            signature: header(DODO_SIGNATURE_HEADER),
          },
          setup.webhookKey,
          clock(),
        ),
      organisationIn: organisationInDodoEvent,
      output: ReceivedSchema,
      dropped: RECEIVED,
      handler: async ({ rawBody, actor, db, requestId, log, header }) => {
        const receipt = await receiveDodoEvent(db, actor, {
          rawBody,
          eventId: header(DODO_ID_HEADER),
          requestId,
          now: clock(),
        });
        const fields = { orgId: actor.orgId, code: `dodo_${receipt}` };
        if (receipt === 'accepted' || receipt === 'repeat') log.info(fields, 'dodo event received');
        else log.warn(fields, 'dodo event dropped');
        return RECEIVED;
      },
    }),
  ];
}
