import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { AdminTransaction } from '../db/admin-client';
import { AppError } from '../errors';
import { signedPlatformWebhookRoute } from '../http/webhook-route';

const TIMESTAMP_TOLERANCE_SECONDS = 300;
const DELIVERY_EVENTS = new Set([
  'email.sent',
  'email.delivery_delayed',
  'email.delivered',
  'email.bounced',
  'email.failed',
  'email.suppressed',
  'email.complained',
]);

type DeliveryStatus = 'accepted' | 'delayed' | 'delivered' | 'bounced' | 'failed';

const statusFor = (eventType: string): DeliveryStatus | null => {
  switch (eventType) {
    case 'email.sent':
      return 'accepted';
    case 'email.delivery_delayed':
      return 'delayed';
    case 'email.delivered':
      return 'delivered';
    case 'email.bounced':
      return 'bounced';
    case 'email.failed':
    case 'email.suppressed':
    case 'email.complained':
      return 'failed';
    default:
      return null;
  }
};

export function verifyResendWebhookSignature(
  secret: string,
  rawBody: Buffer,
  header: (name: string) => string | undefined,
  now: Date,
): boolean {
  const id = header('svix-id');
  const timestamp = header('svix-timestamp');
  const signatures = header('svix-signature');
  if (!id || !timestamp || !signatures || !/^\d+$/.test(timestamp)) return false;
  const seconds = Number(timestamp);
  if (
    !Number.isSafeInteger(seconds) ||
    Math.abs(now.getTime() / 1000 - seconds) > TIMESTAMP_TOLERANCE_SECONDS
  ) {
    return false;
  }
  if (!secret.startsWith('whsec_')) return false;
  let key: Buffer;
  try {
    key = Buffer.from(secret.slice('whsec_'.length), 'base64');
  } catch {
    return false;
  }
  if (key.length === 0) return false;
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.`).update(rawBody).digest();
  return signatures.split(' ').some((entry) => {
    const [version, encoded] = entry.split(',', 2);
    if (version !== 'v1' || !encoded) return false;
    let received: Buffer;
    try {
      received = Buffer.from(encoded, 'base64');
    } catch {
      return false;
    }
    return received.length === expected.length && timingSafeEqual(received, expected);
  });
}

const EventSchema = z
  .object({
    type: z.string().min(1).max(100),
    data: z.object({ email_id: z.string().min(1).max(200) }).loose(),
  })
  .loose();

function mayAdvance(current: string, next: DeliveryStatus): boolean {
  const rank: Record<string, number> = {
    queued: 0,
    sending: 0,
    accepted: 1,
    delayed: 2,
    delivered: 3,
    bounced: 4,
    failed: 5,
  };
  return (rank[next] ?? -1) > (rank[current] ?? -1);
}

export async function reconcileDelivery(
  db: AdminTransaction,
  providerEmailId: string,
  status: DeliveryStatus,
): Promise<void> {
  const platform = await db.platformEmailOutbox.findFirst({
    where: { providerEmailId },
    select: { id: true, status: true },
  });
  if (platform) {
    if (mayAdvance(platform.status, status)) {
      await db.platformEmailOutbox.updateMany({
        where: { id: platform.id, status: platform.status },
        data: {
          status,
          lastFailureCode:
            status === 'bounced' || status === 'failed' ? `provider_${status}` : null,
          claimId: null,
          claimedUntil: null,
        },
      });
    }
    return;
  }
  const tenant = await db.emailOutbox.findFirst({
    where: { providerEmailId },
    select: { id: true, orgId: true, status: true },
  });
  if (!tenant) throw new AppError('unavailable', 'Delivery record is not available yet');
  if (!mayAdvance(tenant.status, status)) return;
  await db.emailOutbox.updateMany({
    where: { id: tenant.id, orgId: tenant.orgId, status: tenant.status },
    data: {
      status,
      lastFailureCode: status === 'bounced' || status === 'failed' ? `provider_${status}` : null,
      claimId: null,
      claimedUntil: null,
    },
  });
}

/** The signed Resend delivery-status endpoint. It stores only allowlisted IDs and event types. */
export function resendWebhookRoute(secret: string, clock: () => Date = () => new Date()) {
  return signedPlatformWebhookRoute({
    url: '/webhooks/resend',
    bodyLimitBytes: 64 * 1024,
    rateLimit: { max: 120, timeWindow: '1 minute' },
    verifySignature: (body, header) => verifyResendWebhookSignature(secret, body, header, clock()),
    output: z.object({ received: z.literal(true) }),
    handler: async ({ rawBody, db, header }) => {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawBody.toString('utf8')) as unknown;
      } catch {
        throw new AppError('invalid_input', 'The webhook body is not valid');
      }
      const parsed = EventSchema.safeParse(parsedJson);
      if (!parsed.success) throw new AppError('invalid_input', 'The webhook body is not valid');
      const event = parsed.data;
      const status = statusFor(event.type);
      if (!status || !DELIVERY_EVENTS.has(event.type)) return { received: true as const };
      const providerEventId = header('svix-id');
      if (!providerEventId) throw new AppError('invalid_input', 'The webhook event id is missing');
      const seen = await db.resendWebhookReceipt.findUnique({
        where: { providerEventId },
        select: { id: true },
      });
      if (seen) return { received: true as const };
      await db.resendWebhookReceipt.create({
        data: { providerEventId, providerEmailId: event.data.email_id, eventType: event.type },
        select: { id: true },
      });
      await reconcileDelivery(db, event.data.email_id, status);
      return { received: true as const };
    },
  });
}
