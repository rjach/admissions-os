import { recordAuditEvents, systemAuditActor } from '../../platform/audit/audit';
import type { FieldKey } from '../../platform/field-encryption';
import {
  handleJob,
  JobError,
  type JobContext,
  type JobPayload,
  type RegisteredJob,
} from '../../platform/jobs';
import { applyDeliveryStatuses, recordInboundMessages } from './inbound.service';
import { WHATSAPP_INBOUND_JOB } from './messaging-job-kinds';
import { openBatch } from './webhook.service';

/**
 * `whatsapp.inbound`: writes one stored webhook delivery into the inbox, in one
 * transaction with the job's end, then clears the sealed batch. Safe to run
 * twice: a processed event is left alone, and messages are unique by Meta's ID.
 */

const PRISMA_UNIQUE_VIOLATION = 'P2002';

type InboundContext = JobContext<JobPayload<'eventId'>>;

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === PRISMA_UNIQUE_VIOLATION
  );
}

async function processEvent(context: InboundContext, fieldKey: FieldKey): Promise<void> {
  const { db, job, payload } = context;
  const now = context.now();
  const counts = await db.$transaction(async (transaction) => {
    const event = await transaction.whatsAppWebhookEvent.findUnique({
      where: { id: payload.eventId },
      select: { id: true, channelAccountId: true, batchSealed: true, processedAt: true },
    });
    if (!event) throw new JobError('event_missing', false);
    if (event.processedAt !== null || event.batchSealed === null) {
      await context.completeIn(transaction);
      return null;
    }
    const channel = await transaction.channelAccount.findUnique({
      where: { id: event.channelAccountId },
      select: { id: true, branchId: true },
    });
    if (!channel) throw new JobError('channel_account_missing', false, { report: true });
    const batch = openBatch(fieldKey, event.batchSealed, job.orgId);
    if (!batch) throw new JobError('batch_invalid', false, { report: true });

    const result = await recordInboundMessages(
      transaction,
      job.orgId,
      channel,
      batch.messages,
      now,
    );
    const statusesApplied = await applyDeliveryStatuses(transaction, batch.statuses, now);
    await transaction.whatsAppWebhookEvent.update({
      where: { id: event.id },
      // The batch holds message text and numbers; once written to the inbox it is not kept.
      data: { batchSealed: { unset: true }, processedAt: now },
      select: { id: true },
    });
    await recordAuditEvents(
      transaction,
      systemAuditActor(job.orgId, null),
      context.requestId,
      result.audit,
    );
    await context.completeIn(transaction);
    return { ...result, audit: undefined, statusesApplied };
  });
  if (counts) {
    context.logger.info(
      {
        jobId: job.id,
        orgId: job.orgId,
        eventId: payload.eventId,
        messagesCreated: counts.messagesCreated,
        messagesSkipped: counts.messagesSkipped,
        leadsCreated: counts.leadsCreated,
        conversationsCreated: counts.conversationsCreated,
        statusesApplied: counts.statusesApplied,
      },
      'whatsapp delivery written',
    );
  }
}

/**
 * @param dependencies - The field key the batch was sealed with
 * @returns The job, for server.ts's job list
 */
export function whatsAppInboundJob(dependencies: { fieldKey: FieldKey }): RegisteredJob {
  return handleJob(WHATSAPP_INBOUND_JOB, async (context) => {
    try {
      await processEvent(context, dependencies.fieldKey);
    } catch (error) {
      // Two deliveries from a new sender at once: both try to create the lead or the
      // conversation, the unique index keeps one, and this run starts again.
      if (isUniqueViolation(error)) throw new JobError('write_race', true);
      throw error;
    }
  });
}
