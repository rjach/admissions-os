import { TENANT_SUSPEND_AUDIT_ACTION } from '@aos/shared';
import { recordAudit, systemAuditActor } from '../../platform/audit/audit';
import {
  handleJob,
  JobError,
  type JobContext,
  type JobPayload,
  type RegisteredJob,
} from '../../platform/jobs';
import { WHATSAPP_SEND_JOB } from './messaging-job-kinds';
import { WhatsAppGatewayError } from './whatsapp-gateway';
import type { WhatsAppSetup } from './whatsapp-setup';
import { openAccessToken } from './whatsapp-token';

/**
 * `whatsapp.send`: sends one queued message through the gateway, outside any
 * transaction, then records Meta's ID and `sent`, or the failure, in one short
 * transaction with the job's end and its audit event.
 *
 * Meta takes no idempotency key, so a send is never repeated: a second attempt
 * (after a crash or a lost lease, when the first may have reached Meta) marks
 * the message `send_interrupted` instead, and the person sends again if needed.
 *
 * A send queued before its organisation was suspended is not sent after the
 * restore (founder, 10 December 2026): the job parks while the organisation is
 * suspended, and when it runs and finds a suspension recorded since the message
 * was queued, it marks the message `held` for a person to send or cancel. The
 * suspension is read from the organisation's own audit log, where the admin
 * portal copies it. That copy can over-report (docs/12, "Accepted trade-offs"):
 * then a send is held that could have gone, which a person releases.
 */

type SendContext = JobContext<JobPayload<'messageId'>>;

/** Why a send did not happen, as stored on the message. A subset of SEND_FAILURES. */
type SendFailure = WhatsAppGatewayError['failure'] | 'number_disconnected' | 'send_interrupted';

type SendOutcome =
  | { sent: true; metaMessageId: string }
  | { sent: false; failure: SendFailure; metaErrorCode: number | null };

interface QueuedMessage {
  id: string;
  conversationId: string;
  type: string;
  text: string | null;
  templateName: string | null;
  templateLanguage: string | null;
  templateParameters: string[];
  /** When the person pressed send, or released a held send. */
  sentAt: Date;
}

async function loadQueued(context: SendContext): Promise<QueuedMessage | null> {
  const message = await context.db.message.findUnique({
    where: { id: context.payload.messageId },
    select: {
      id: true,
      conversationId: true,
      direction: true,
      type: true,
      text: true,
      templateName: true,
      templateLanguage: true,
      templateParameters: true,
      deliveryState: true,
      sentAt: true,
    },
  });
  if (message?.direction !== 'outbound') throw new JobError('message_missing', false);
  return message.deliveryState === 'queued' ? message : null;
}

function failed(failure: SendFailure, metaErrorCode: number | null = null): SendOutcome {
  return { sent: false, failure, metaErrorCode };
}

async function sendAtMeta(
  context: SendContext,
  setup: WhatsAppSetup,
  message: QueuedMessage,
): Promise<SendOutcome> {
  const orgId = context.job.orgId;
  const conversation = await context.db.conversation.findUniqueOrThrow({
    where: { id: message.conversationId },
    select: { channelAccountId: true, contactWaId: true },
  });
  const channel = await context.db.channelAccount.findUniqueOrThrow({
    where: { id: conversation.channelAccountId },
    select: { status: true, tokenSealed: true, phoneNumberId: true },
  });
  // WhatsApp switched off on this server counts as a disconnected number: nothing can send.
  if (setup.mode === 'off' || channel.status !== 'connected' || channel.tokenSealed === null) {
    return failed('number_disconnected');
  }
  const accessToken = openAccessToken(setup.tokenKey, channel.tokenSealed, orgId);
  const target = {
    accessToken,
    phoneNumberId: channel.phoneNumberId,
    to: conversation.contactWaId,
  };
  try {
    const sent =
      message.type === 'template' && message.templateName !== null
        ? await setup.gateway.sendTemplate({
            ...target,
            templateName: message.templateName,
            language: message.templateLanguage ?? '',
            parameters: message.templateParameters,
          })
        : await setup.gateway.sendText({ ...target, text: message.text ?? '' });
    return { sent: true, metaMessageId: sent.metaMessageId };
  } catch (error) {
    if (error instanceof WhatsAppGatewayError) return failed(error.failure, error.metaErrorCode);
    throw error;
  }
}

/** Whether the organisation was suspended after the message was queued. */
async function suspendedSinceQueued(context: SendContext, message: QueuedMessage) {
  const suspension = await context.db.auditEvent.findFirst({
    where: { action: TENANT_SUSPEND_AUDIT_ACTION, occurredAt: { gte: message.sentAt } },
    select: { id: true },
  });
  return suspension !== null;
}

async function hold(context: SendContext, messageId: string) {
  await context.db.$transaction(async (transaction) => {
    await transaction.message.updateMany({
      where: { id: messageId, deliveryState: 'queued' },
      data: { deliveryState: 'held', deliveryUpdatedAt: context.now() },
    });
    await recordAudit(
      transaction,
      systemAuditActor(context.job.orgId, context.enqueuedByUserId),
      context.requestId,
      { action: 'whatsapp_message.held', resourceType: 'message', resourceId: messageId },
    );
    await context.completeIn(transaction);
  });
  context.logger.info(
    { jobId: context.job.id, orgId: context.job.orgId, messageId, code: 'held' },
    'whatsapp send held after a suspension',
  );
}

async function record(context: SendContext, messageId: string, outcome: SendOutcome) {
  const now = context.now();
  await context.db.$transaction(async (transaction) => {
    // Conditional on `queued`, so a late second run cannot overwrite a recorded outcome.
    await transaction.message.updateMany({
      where: { id: messageId, deliveryState: 'queued' },
      data: outcome.sent
        ? { metaMessageId: outcome.metaMessageId, deliveryState: 'sent', deliveryUpdatedAt: now }
        : {
            deliveryState: 'failed',
            sendFailureCode: outcome.failure,
            deliveryErrorCode: outcome.metaErrorCode,
            deliveryUpdatedAt: now,
          },
    });
    await recordAudit(
      transaction,
      systemAuditActor(context.job.orgId, context.enqueuedByUserId),
      context.requestId,
      {
        action: outcome.sent ? 'whatsapp_message.sent' : 'whatsapp_message.send_failed',
        resourceType: 'message',
        resourceId: messageId,
      },
    );
    await context.completeIn(transaction);
  });
  context.logger.info(
    {
      jobId: context.job.id,
      orgId: context.job.orgId,
      messageId,
      code: outcome.sent ? 'sent' : outcome.failure,
      metaErrorCode: outcome.sent ? null : outcome.metaErrorCode,
    },
    'whatsapp send finished',
  );
}

/**
 * @param dependencies - The WhatsApp setup from start-up
 * @returns The job, for server.ts's job list
 */
export function whatsAppSendJob(dependencies: { setup: WhatsAppSetup }): RegisteredJob {
  return handleJob(WHATSAPP_SEND_JOB, async (context) => {
    const message = await loadQueued(context);
    if (!message) {
      // Recorded by an earlier run.
      await context.db.$transaction((transaction) => context.completeIn(transaction));
      return;
    }
    if (context.job.attempt === 1 && (await suspendedSinceQueued(context, message))) {
      await hold(context, message.id);
      return;
    }
    const outcome =
      context.job.attempt > 1
        ? failed('send_interrupted')
        : await sendAtMeta(context, dependencies.setup, message);
    await record(context, message.id, outcome);
  });
}
