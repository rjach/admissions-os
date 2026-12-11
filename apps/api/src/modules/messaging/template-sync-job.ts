import { listForbiddenWordingCategories } from '../ai';
import { recordAudit, systemAuditActor } from '../../platform/audit/audit';
import {
  handleJob,
  JobError,
  type JobContext,
  type JobPayload,
  type RegisteredJob,
} from '../../platform/jobs';
import { WHATSAPP_TEMPLATE_SYNC_JOB } from './messaging-job-kinds';
import { MAX_TEMPLATES_LISTED } from './templates.service';
import { WhatsAppGatewayError, type WhatsAppTemplate } from './whatsapp-gateway';
import type { WhatsAppSetup } from './whatsapp-setup';
import { openAccessToken } from './whatsapp-token';

/**
 * `whatsapp.template_sync`: lists one number's templates at Meta, outside any
 * transaction, then replaces the synced copies of that account's templates in
 * one short transaction with its audit event. Templates Meta no longer lists
 * are removed; sent messages keep the template's name, not a reference. Each
 * body is scanned for banned claims and the kinds found are stored as a warning.
 */

type SyncContext = JobContext<JobPayload<'channelAccountId'>>;

async function listAtMeta(context: SyncContext, setup: WhatsAppSetup) {
  const channel = await context.db.channelAccount.findUnique({
    where: { id: context.payload.channelAccountId },
    select: { id: true, wabaId: true, status: true, tokenSealed: true },
  });
  if (!channel) throw new JobError('channel_account_missing', false);
  if (channel.status !== 'connected' || channel.tokenSealed === null) {
    throw new JobError('number_disconnected', false);
  }
  if (setup.mode === 'off') throw new JobError('whatsapp_off', false, { report: true });
  const accessToken = openAccessToken(setup.tokenKey, channel.tokenSealed, context.job.orgId);
  try {
    const templates = await setup.gateway.listTemplates({ accessToken, wabaId: channel.wabaId });
    return { channel, templates: templates.slice(0, MAX_TEMPLATES_LISTED) };
  } catch (error) {
    if (!(error instanceof WhatsAppGatewayError)) throw error;
    throw new JobError(error.failure, error.failure === 'meta_unreachable');
  }
}

async function store(
  context: SyncContext,
  channel: { id: string; wabaId: string },
  templates: readonly WhatsAppTemplate[],
): Promise<void> {
  const orgId = context.job.orgId;
  const now = context.now();
  await context.db.$transaction(async (transaction) => {
    await context.holdLeaseIn(transaction);
    // One upsert per template (at most MAX_TEMPLATES_LISTED, usually a handful), so each
    // keeps its ID across syncs and a sender's open compose box still points at it.
    for (const template of templates) {
      const fields = {
        category: template.category,
        status: template.status,
        bodyText: template.bodyText,
        parameterCount: template.parameterCount,
        // Meta approved this text and staff may still send it; the warning tells them what we found.
        wordingWarning:
          template.bodyText === null ? [] : listForbiddenWordingCategories(template.bodyText),
        syncedAt: now,
      };
      await transaction.messageTemplate.upsert({
        where: {
          orgId_wabaId_name_language: {
            orgId,
            wabaId: channel.wabaId,
            name: template.name,
            language: template.language,
          },
        },
        create: {
          orgId,
          wabaId: channel.wabaId,
          name: template.name,
          language: template.language,
          ...fields,
        },
        update: fields,
        select: { id: true },
      });
    }
    await transaction.messageTemplate.deleteMany({
      where: { wabaId: channel.wabaId, syncedAt: { lt: now } },
    });
    await recordAudit(
      transaction,
      systemAuditActor(orgId, context.enqueuedByUserId),
      context.requestId,
      { action: 'whatsapp.template_sync', resourceType: 'channel_account', resourceId: channel.id },
    );
    await context.completeIn(transaction);
  });
  context.logger.info(
    { jobId: context.job.id, orgId, channelAccountId: channel.id, templates: templates.length },
    'whatsapp templates synced',
  );
}

/**
 * @param dependencies - The WhatsApp setup from start-up
 * @returns The job, for server.ts's job list
 */
export function whatsAppTemplateSyncJob(dependencies: { setup: WhatsAppSetup }): RegisteredJob {
  return handleJob(WHATSAPP_TEMPLATE_SYNC_JOB, async (context) => {
    const { channel, templates } = await listAtMeta(context, dependencies.setup);
    await store(context, channel, templates);
  });
}
