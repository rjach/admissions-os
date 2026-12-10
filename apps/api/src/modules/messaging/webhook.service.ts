import { createHash } from 'node:crypto';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { openField, sealField, type FieldKey } from '../../platform/field-encryption';
import type { WebhookLogger } from '../../platform/http/webhook-route';
import { enqueueJob } from '../../platform/jobs';
import { WHATSAPP_INBOUND_JOB } from './messaging-job-kinds';
import { InboundBatchSchema, parseMetaWebhook, type InboundBatch } from './webhook-payload';

/**
 * Receiving a signed WhatsApp delivery for one organisation (docs/08, W2-W6).
 * Runs inside that organisation's tenant scope, in the request's transaction.
 * Only changes for a phone number connected in this organisation are kept;
 * the rest are dropped and counted. What is kept is stored sealed and queued
 * for `whatsapp.inbound`, so the response goes back to Meta at once.
 */

const BATCH_BINDING = { model: 'WhatsAppWebhookEvent', field: 'batch' } as const;

export interface WebhookReceipt {
  /** Events stored, one per connected number in the delivery. */
  accepted: number;
  /** Changes for numbers not connected in this organisation. */
  droppedNumbers: number;
  /** Items Meta sent that we could not read or do not process. */
  skipped: number;
}

function parseJson(rawBody: Buffer): unknown {
  try {
    return JSON.parse(rawBody.toString('utf8'));
  } catch {
    return undefined;
  }
}

/**
 * Seals a batch for storage, bound to the organisation.
 *
 * @returns The sealed batch
 */
export function sealBatch(fieldKey: FieldKey, batch: InboundBatch, orgId: string): string {
  return sealField(fieldKey, JSON.stringify(batch), { orgId, ...BATCH_BINDING });
}

/**
 * Opens a stored batch and checks it against the batch schema.
 *
 * @returns The batch, or null when it does not open or does not match
 */
export function openBatch(fieldKey: FieldKey, sealed: string, orgId: string): InboundBatch | null {
  try {
    const parsed = InboundBatchSchema.safeParse(
      JSON.parse(openField(fieldKey, sealed, { orgId, ...BATCH_BINDING })),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Stores and queues what a signed delivery holds for this organisation's connected numbers.
 *
 * @param db - The tenant client in the request's transaction
 * @param actor - The organisation's system actor, from the webhook pipeline
 * @param delivery - The raw body (signature already checked), the request, the time and the field key
 * @returns Counts only, for the log line
 */
export async function receiveWhatsAppDelivery(
  db: TenantTransaction,
  actor: Actor,
  delivery: { rawBody: Buffer; requestId: string; now: Date; fieldKey: FieldKey },
): Promise<WebhookReceipt> {
  const parsed = parseMetaWebhook(parseJson(delivery.rawBody));
  const phoneNumberIds = [...parsed.batches.keys()];
  if (phoneNumberIds.length === 0) {
    return { accepted: 0, droppedNumbers: 0, skipped: parsed.skipped };
  }
  const accounts = await db.channelAccount.findMany({
    where: { phoneNumberId: { in: phoneNumberIds }, status: 'connected' },
    select: { id: true, phoneNumberId: true },
  });
  const origin = { orgId: actor.orgId, userId: null, requestId: delivery.requestId };
  // Meta may retry a delivery, and a captured signed body is replayable. Keep
  // a one-way key so exact replays do not create another event or job.
  const deliveryHash = createHash('sha256').update(delivery.rawBody).digest('hex');
  // One event per connected number in the delivery: almost always one.
  for (const account of accounts) {
    const batch = parsed.batches.get(account.phoneNumberId);
    if (!batch) continue;
    const duplicate = await db.whatsAppWebhookEvent.findUnique({
      where: {
        orgId_channelAccountId_deliveryHash: {
          orgId: actor.orgId,
          channelAccountId: account.id,
          deliveryHash,
        },
      },
      select: { id: true },
    });
    if (duplicate) continue;
    const event = await db.whatsAppWebhookEvent.create({
      data: {
        orgId: actor.orgId,
        channelAccountId: account.id,
        deliveryHash,
        batchSealed: sealBatch(delivery.fieldKey, batch, actor.orgId),
        messageCount: batch.messages.length,
        statusCount: batch.statuses.length,
        receivedAt: delivery.now,
      },
      select: { id: true },
    });
    await enqueueJob(db, origin, WHATSAPP_INBOUND_JOB, { eventId: event.id }, delivery.now);
  }
  return {
    accepted: accounts.length,
    droppedNumbers: phoneNumberIds.length - accounts.length,
    skipped: parsed.skipped,
  };
}

/**
 * One line per delivery: the organisation and counts. Never numbers or text.
 *
 * @param log - The request's logger
 */
export function logReceipt(log: WebhookLogger, orgId: string, receipt: WebhookReceipt): void {
  const fields = { orgId, ...receipt };
  if (receipt.droppedNumbers > 0) {
    log.warn({ ...fields, code: 'whatsapp_foreign_number' }, 'whatsapp delivery partly dropped');
    return;
  }
  log.info(fields, 'whatsapp delivery received');
}
