import { WORDING_CATEGORIES, type WordingCategory } from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { enqueueJob, latestJobOn } from '../../platform/jobs';
import { loadVisibleConversation, type InboxViewer } from './inbox-scope';
import { WHATSAPP_TEMPLATE_SYNC_JOB } from './messaging-job-kinds';
import { replyWindow, templatesAllowed } from './reply-window';

/**
 * Message templates (release plan, area 9, "Template status"): fetched from
 * Meta when the owner presses Sync, per number, by the `whatsapp.template_sync`
 * job. Senders list the templates of a conversation's number.
 */

/** Meta's first page holds up to 100; this bounds the list and the sync's writes. */
export const MAX_TEMPLATES_LISTED = 200;
const PENDING_STATUSES = new Set(['queued', 'running']);
const KNOWN_WORDING: ReadonlySet<string> = new Set(WORDING_CATEGORIES);

function isWordingCategory(value: string): value is WordingCategory {
  return KNOWN_WORDING.has(value);
}

const TEMPLATE_FIELDS = {
  id: true,
  name: true,
  language: true,
  category: true,
  status: true,
  bodyText: true,
  parameterCount: true,
  wordingWarning: true,
  syncedAt: true,
} as const;

/**
 * The templates of a conversation's number, by name, and whether one may be
 * sent now (inside the window or with opt-in).
 *
 * @throws AppError not_found outside scope
 */
export async function listConversationTemplates(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
  now: Date,
) {
  const conversation = await loadVisibleConversation(db, viewer, conversationId);
  const channel = await db.channelAccount.findUniqueOrThrow({
    where: { id: conversation.channelAccountId },
    select: { wabaId: true, status: true },
  });
  const rows = await db.messageTemplate.findMany({
    where: { wabaId: channel.wabaId },
    orderBy: [{ name: 'asc' }, { language: 'asc' }],
    take: MAX_TEMPLATES_LISTED,
    select: TEMPLATE_FIELDS,
  });
  return {
    items: rows.map((row) => ({
      ...row,
      parameterCount: row.parameterCount ?? 0,
      wordingWarning: row.wordingWarning.flatMap((category) =>
        isWordingCategory(category) ? [category] : [],
      ),
      syncedAt: row.syncedAt.toISOString(),
    })),
    templatesAllowed:
      channel.status === 'connected' &&
      templatesAllowed(replyWindow(conversation.lastInboundAt, now), conversation.optInAt),
  };
}

/**
 * Where one number's template sync stands, and what the last sync stored.
 *
 * @throws AppError not_found for a number not in this organisation
 */
export async function readTemplateSync(db: TenantTransaction, channelAccountId: string) {
  const channel = await db.channelAccount.findUnique({
    where: { id: channelAccountId },
    select: { id: true, wabaId: true },
  });
  if (!channel) throw notFound('WhatsApp number', { channelAccountId });
  const job = await latestJobOn(db, WHATSAPP_TEMPLATE_SYNC_JOB, channel.id);
  const templateCount = await db.messageTemplate.count({ where: { wabaId: channel.wabaId } });
  const latest = await db.messageTemplate.findFirst({
    where: { wabaId: channel.wabaId },
    orderBy: { syncedAt: 'desc' },
    select: { syncedAt: true },
  });
  return {
    channelAccountId: channel.id,
    status: job?.status ?? null,
    failure: job?.status === 'failed' ? (job.lastErrorCode ?? null) : null,
    templateCount,
    lastSyncedAt: latest?.syncedAt.toISOString() ?? null,
  };
}

/**
 * Queues a sync of one number's templates, unless one is already waiting or running.
 *
 * @returns The sync's state
 * @throws AppError not_found for a number not in this organisation; conflict when it is disconnected
 */
export async function requestTemplateSync(
  db: TenantTransaction,
  actor: Actor,
  channelAccountId: string,
  request: { now: Date; requestId: string },
) {
  const channel = await db.channelAccount.findUnique({
    where: { id: channelAccountId },
    select: { id: true, status: true },
  });
  if (!channel) throw notFound('WhatsApp number', { channelAccountId });
  if (channel.status !== 'connected') {
    throw new AppError('conflict', 'This WhatsApp number is disconnected. Connect it again first', {
      logContext: { channelAccountId },
    });
  }
  const latest = await latestJobOn(db, WHATSAPP_TEMPLATE_SYNC_JOB, channel.id);
  if (!latest || !PENDING_STATUSES.has(latest.status)) {
    await enqueueJob(
      db,
      { orgId: actor.orgId, userId: actor.userId, requestId: request.requestId },
      WHATSAPP_TEMPLATE_SYNC_JOB,
      { channelAccountId: channel.id },
      request.now,
    );
  }
  return readTemplateSync(db, channel.id);
}
