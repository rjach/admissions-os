import { z } from 'zod';
import { hashToken, tokenHashesMatch } from '../../platform/auth/tokens';
import { AppError } from '../../platform/errors';
import type { FieldKey } from '../../platform/field-encryption';
import type { RegisteredRoute } from '../../platform/http/route';
import { signedWebhookRoute, webhookHandshakeRoute } from '../../platform/http/webhook-route';
import { META_SIGNATURE_HEADER, verifyMetaSignature } from './meta-signature';
import type { WhatsAppSetup } from './whatsapp-setup';
import { logReceipt, receiveWhatsAppDelivery } from './webhook.service';

/**
 * Meta's WhatsApp webhook for one organisation, at the callback URL each
 * organisation's WABA was subscribed with: `/api/webhooks/whatsapp/{orgId}`.
 *
 * Every signed delivery is answered 200, including ones for an unknown
 * organisation or a number not connected here: Meta retries any other answer
 * for days and would keep resending events we will never accept. Only a bad
 * signature is refused.
 */

const WEBHOOK_URL = '/webhooks/whatsapp/:organisationId';
/** Meta's deliveries are small; this bounds what an attacker can make us hash and parse. */
const WEBHOOK_BODY_LIMIT_BYTES = 1024 * 1024;
/** Meta sends from shared addresses, so the limit is per address and generous. */
const WEBHOOK_RATE_LIMIT = { max: 1200, timeWindow: '1 minute' };
const HANDSHAKE_RATE_LIMIT = { max: 30, timeWindow: '1 minute' };
const MAX_VERIFY_TOKEN_LENGTH = 256;
// Meta's challenge is a number in practice; anything else is refused rather than echoed.
const CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

const HandshakeQuerySchema = z.strictObject({
  'hub.mode': z.literal('subscribe'),
  'hub.verify_token': z.string().min(1).max(MAX_VERIFY_TOKEN_LENGTH),
  'hub.challenge': z.string().regex(CHALLENGE_PATTERN),
});

const ReceivedSchema = z.object({ received: z.literal(true) });
const RECEIVED = { received: true as const };

export interface WhatsAppWebhookDependencies {
  setup: WhatsAppSetup;
  fieldKey: FieldKey;
  clock: () => Date;
}

/**
 * @returns The handshake and the delivery route, for routes.ts
 */
export function whatsAppWebhookRoutes(
  dependencies: WhatsAppWebhookDependencies,
): RegisteredRoute[] {
  const { setup, fieldKey, clock } = dependencies;
  return [
    webhookHandshakeRoute({
      url: WEBHOOK_URL,
      input: { query: HandshakeQuerySchema },
      output: z.string(),
      rateLimit: HANDSHAKE_RATE_LIMIT,
      handler: ({ query }) => {
        if (setup.mode === 'off') {
          throw new AppError('unavailable', 'WhatsApp is not set up on this server');
        }
        // Hashes first, so the comparison is constant time whatever the lengths.
        const matches = tokenHashesMatch(
          hashToken(setup.verifyToken),
          hashToken(query['hub.verify_token']),
        );
        if (!matches) throw new AppError('forbidden', 'The verify token is not valid');
        return Promise.resolve(query['hub.challenge']);
      },
    }),
    signedWebhookRoute({
      url: WEBHOOK_URL,
      bodyLimitBytes: WEBHOOK_BODY_LIMIT_BYTES,
      rateLimit: WEBHOOK_RATE_LIMIT,
      // With WhatsApp off there is no secret to check against, so nothing is accepted.
      verifySignature: (rawBody, header) =>
        setup.mode !== 'off' &&
        verifyMetaSignature(rawBody, header(META_SIGNATURE_HEADER), setup.appSecret),
      output: ReceivedSchema,
      dropped: RECEIVED,
      handler: async ({ rawBody, actor, db, requestId, log }) => {
        const receipt = await receiveWhatsAppDelivery(db, actor, {
          rawBody,
          requestId,
          now: clock(),
          fieldKey,
        });
        logReceipt(log, actor.orgId, receipt);
        return RECEIVED;
      },
    }),
  ];
}
