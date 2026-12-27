import { randomUUID } from 'node:crypto';
import type { Database } from '../db/database';
import type { FieldKey } from '../field-encryption';
import { runWithContext } from '../context';
import { systemActor } from '../jobs/system-actor';
import type { EmailSender } from './resend-email';
import { openPlatformEmail, openTenantEmail } from './email-outbox';

const BATCH_SIZE = 20;
const MAX_ATTEMPTS = 8;
const LEASE_MS = 60_000;
const OUTBOX_RETENTION_MS = 30 * 24 * 60 * 60_000;
const PRUNE_INTERVAL_MS = 6 * 60 * 60_000;
const RETRY_MS = [5_000, 30_000, 120_000, 600_000, 1_800_000, 7_200_000, 21_600_000];

export interface OutboxLogger {
  info(fields: Record<string, unknown>, message: string): void;
  warn(fields: Record<string, unknown>, message: string): void;
}

export interface EmailOutboxDispatcher {
  start(): void;
  stop(): Promise<void>;
  runOnce(): Promise<number>;
}

/**
 * Sends encrypted outbox records after the owning transaction has committed.
 * Conditional claims and a stable provider idempotency key make multiple API
 * replicas and crashes safe: an accepted request can be repeated without a
 * second email, and a lease expiry makes abandoned work recoverable.
 */
export function createEmailOutboxDispatcher(options: {
  db: Database;
  fieldKey: FieldKey;
  sender: EmailSender;
  logger: OutboxLogger;
  clock?: () => Date;
  pollMs?: number;
}): EmailOutboxDispatcher {
  const clock = options.clock ?? (() => new Date());
  const pollMs = options.pollMs ?? 2_000;
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<number> | undefined;
  let stopping = false;
  let lastPrunedAt = Number.NEGATIVE_INFINITY;

  async function pruneExpired(): Promise<void> {
    const now = clock();
    if (now.getTime() - lastPrunedAt < PRUNE_INTERVAL_MS) return;
    lastPrunedAt = now.getTime();
    const cutoff = new Date(now.getTime() - OUTBOX_RETENTION_MS);
    try {
      await options.db.emailOutbox.platformEmailOutbox.deleteMany({
        where: { createdAt: { lt: cutoff } },
      });
      await options.db.emailOutbox.resendWebhookReceipt.deleteMany({
        where: { receivedAt: { lt: cutoff } },
      });
      const organisations = await options.db.emailOutbox.organisation.findMany({
        select: { id: true },
      });
      for (const organisation of organisations) {
        await runWithContext(
          { requestId: 'email-outbox:retention', actor: systemActor(organisation.id) },
          () => options.db.tenant.emailOutbox.deleteMany({ where: { createdAt: { lt: cutoff } } }),
        );
      }
    } catch {
      options.logger.warn({ cutoff }, 'email outbox retention cleanup deferred');
      lastPrunedAt = Number.NEGATIVE_INFINITY;
    }
  }

  async function sendClaimed(
    kind: 'tenant' | 'platform',
    row: {
      id: string;
      orgId?: string;
      payloadSealed: string;
      attempts: number;
      claimId: string;
    },
  ): Promise<void> {
    const orgId = row.orgId;
    if (kind === 'tenant' && !orgId) throw new Error('Tenant email organisation is missing');
    const queued =
      kind === 'tenant'
        ? openTenantEmail(options.fieldKey, orgId ?? '', row.payloadSealed)
        : openPlatformEmail(options.fieldKey, row.payloadSealed);
    const { rejectionCleanup, ...message } = queued;
    if (kind === 'tenant' && rejectionCleanup) {
      const account = await runWithContext(
        { requestId: `email-outbox:check:${row.id}`, actor: systemActor(orgId ?? '') },
        () =>
          options.db.tenant.portalAccount.findUnique({
            where: { id: rejectionCleanup.accountId },
            select: { codeHash: true },
          }),
      );
      if (
        new Date(rejectionCleanup.expiresAt) <= clock() ||
        account?.codeHash !== rejectionCleanup.codeHash
      ) {
        await runWithContext(
          { requestId: `email-outbox:expire:${row.id}`, actor: systemActor(orgId ?? '') },
          () =>
            options.db.tenant.emailOutbox.updateMany({
              where: { id: row.id, claimId: row.claimId },
              data: {
                status: 'failed',
                lastFailureCode: 'code_superseded_or_expired',
                claimId: null,
                claimedUntil: null,
              },
            }),
        );
        return;
      }
    }
    const receipt = options.sender.sendWithReceipt
      ? await options.sender.sendWithReceipt(message)
      : { status: await options.sender.send(message) };
    const now = clock();
    const nextAttempt = RETRY_MS[Math.min(row.attempts - 1, RETRY_MS.length - 1)] ?? 21_600_000;
    const terminal = receipt.status === 'rejected' || row.attempts >= MAX_ATTEMPTS;
    const update = {
      status: receipt.status === 'accepted' ? 'accepted' : terminal ? 'failed' : 'queued',
      claimId: null,
      claimedUntil: null,
      nextAttemptAt:
        receipt.status === 'accepted' || terminal ? now : new Date(now.getTime() + nextAttempt),
      lastFailureCode: receipt.status === 'accepted' ? null : `provider_${receipt.status}`,
      ...(receipt.providerEmailId ? { providerEmailId: receipt.providerEmailId } : {}),
    };
    if (kind === 'tenant') {
      await runWithContext(
        { requestId: `email-outbox:${row.id}`, actor: systemActor(orgId ?? '') },
        () =>
          options.db.tenant.$transaction(async (transaction) => {
            const updated = await transaction.emailOutbox.updateMany({
              where: { id: row.id, status: 'sending', claimId: row.claimId },
              data: update,
            });
            if (updated.count === 1 && receipt.status === 'rejected' && rejectionCleanup) {
              await transaction.portalAccount.updateMany({
                where: {
                  id: rejectionCleanup.accountId,
                  codeHash: rejectionCleanup.codeHash,
                  codeExpiresAt: new Date(rejectionCleanup.expiresAt),
                },
                data: {
                  codeHash: null,
                  codeExpiresAt: null,
                  codeAttemptCount: 0,
                  codeSentAt: rejectionCleanup.previousCodeSentAt.map((sentAt) => new Date(sentAt)),
                },
              });
            }
          }),
      );
    } else {
      await options.db.admin.platformEmailOutbox.updateMany({
        where: { id: row.id, status: 'sending', claimId: row.claimId },
        data: update,
      });
    }
    if (receipt.status !== 'accepted') {
      options.logger.warn(
        { outboxId: row.id, kind, status: receipt.status, attempt: row.attempts },
        'email delivery not accepted',
      );
    } else {
      options.logger.info(
        { outboxId: row.id, kind, attempt: row.attempts },
        'email accepted by provider',
      );
    }
  }

  async function claimTenant(orgId: string): Promise<number> {
    return runWithContext(
      { requestId: 'email-outbox:claim', actor: systemActor(orgId) },
      async () => {
        const now = clock();
        const rows = await options.db.tenant.emailOutbox.findMany({
          where: {
            OR: [
              { status: 'queued', nextAttemptAt: { lte: now } },
              { status: 'sending', claimedUntil: { lt: now } },
            ],
          },
          orderBy: { nextAttemptAt: 'asc' },
          take: BATCH_SIZE,
          select: { id: true, attempts: true },
        });
        let sent = 0;
        for (const item of rows) {
          const now = clock();
          const claimId = randomUUID();
          const claim = await options.db.tenant.emailOutbox.updateMany({
            where: {
              id: item.id,
              OR: [
                { status: 'queued', nextAttemptAt: { lte: now } },
                { status: 'sending', claimedUntil: { lt: now } },
              ],
            },
            data: {
              status: 'sending',
              claimId,
              claimedUntil: new Date(now.getTime() + LEASE_MS),
              attempts: item.attempts + 1,
            },
          });
          if (claim.count !== 1) continue;
          const row = await options.db.tenant.emailOutbox.findUnique({
            where: { id: item.id },
            select: { id: true, payloadSealed: true, claimId: true },
          });
          if (!row?.claimId || row.claimId !== claimId) continue;
          try {
            await sendClaimed('tenant', {
              ...row,
              orgId,
              attempts: item.attempts + 1,
              claimId: row.claimId,
            });
          } catch {
            // Leave the lease to expire: this covers a crash after provider acceptance.
            options.logger.warn({ outboxId: row.id, orgId }, 'email outbox attempt deferred');
          }
          sent += 1;
        }
        return sent;
      },
    );
  }

  async function claimPlatform(): Promise<number> {
    const now = clock();
    const rows = await options.db.emailOutbox.platformEmailOutbox.findMany({
      where: {
        OR: [
          { status: 'queued', nextAttemptAt: { lte: now } },
          { status: 'sending', claimedUntil: { lt: now } },
        ],
      },
      orderBy: { nextAttemptAt: 'asc' },
      take: BATCH_SIZE,
      select: { id: true, attempts: true },
    });
    let sent = 0;
    for (const item of rows) {
      const now = clock();
      const claimId = randomUUID();
      const claim = await options.db.emailOutbox.platformEmailOutbox.updateMany({
        where: {
          id: item.id,
          OR: [
            { status: 'queued', nextAttemptAt: { lte: now } },
            { status: 'sending', claimedUntil: { lt: now } },
          ],
        },
        data: {
          status: 'sending',
          claimId,
          claimedUntil: new Date(now.getTime() + LEASE_MS),
          attempts: item.attempts + 1,
        },
      });
      if (claim.count !== 1) continue;
      const row = await options.db.emailOutbox.platformEmailOutbox.findUnique({
        where: { id: item.id },
        select: { id: true, payloadSealed: true, claimId: true },
      });
      if (!row?.claimId || row.claimId !== claimId) continue;
      try {
        await sendClaimed('platform', {
          ...row,
          attempts: item.attempts + 1,
          claimId: row.claimId,
        });
      } catch {
        options.logger.warn({ outboxId: row.id }, 'platform email outbox attempt deferred');
      }
      sent += 1;
    }
    return sent;
  }

  async function runOnce(): Promise<number> {
    await pruneExpired();
    const organisations = await options.db.emailOutbox.organisation.findMany({
      where: { status: 'active' },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    let sent = await claimPlatform();
    for (const organisation of organisations) sent += await claimTenant(organisation.id);
    return sent;
  }

  function schedule(): void {
    if (stopping) return;
    timer = setTimeout(() => {
      running = runOnce()
        .catch(() => 0)
        .finally(() => {
          running = undefined;
          schedule();
        });
    }, pollMs);
  }

  return {
    start() {
      stopping = false;
      schedule();
    },
    async stop() {
      stopping = true;
      if (timer) clearTimeout(timer);
      if (running) await running;
    },
    runOnce,
  };
}
