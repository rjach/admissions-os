import { randomUUID } from 'node:crypto';
import type { TransactionalEmail } from './resend-email';
import type { FieldKey } from '../field-encryption';
import { openField, sealField } from '../field-encryption';
import type { TenantTransaction } from '../db/database';
import type { AdminTransaction } from '../db/admin-client';
import { hashOneTimeCode } from '../portal-auth/portal-code';
import { portalCodeEmail } from './resend-email';

export interface QueuedEmail extends Omit<TransactionalEmail, 'deliveryKey'> {
  deliveryKey: string;
  rejectionCleanup?: {
    accountId: string;
    codeHash: string;
    expiresAt: string;
    previousCodeSentAt: string[];
  };
}

function payloadFor(
  key: FieldKey,
  email: TransactionalEmail,
  binding: string,
  rejectionCleanup?: QueuedEmail['rejectionCleanup'],
): {
  payloadSealed: string;
  deliveryKey: string;
} {
  // The key persisted in the outbox is random and stable across retries. The original
  // route-derived value may contain an invitation token, so it is deliberately discarded.
  const deliveryKey = randomUUID();
  const message = {
    to: email.to,
    subject: email.subject,
    text: email.text,
    deliveryKey,
    ...(rejectionCleanup ? { rejectionCleanup } : {}),
  };
  return {
    payloadSealed: sealField(key, JSON.stringify(message), {
      orgId: binding,
      model: binding === 'platform' ? 'PlatformEmailOutbox' : 'EmailOutbox',
      field: 'payloadSealed',
    }),
    deliveryKey,
  };
}

export async function enqueueTenantEmail(
  db: Pick<TenantTransaction, 'emailOutbox'>,
  key: FieldKey,
  orgId: string,
  email: TransactionalEmail,
  rejectionCleanup?: QueuedEmail['rejectionCleanup'],
): Promise<void> {
  const payload = payloadFor(key, email, orgId, rejectionCleanup);
  await db.emailOutbox.create({
    data: { ...payload, orgId, status: 'queued' },
    select: { id: true },
  });
}

/** Queues the portal code in the same transaction that stores its hash. */
export async function enqueuePortalCodeEmail(
  db: Pick<TenantTransaction, 'emailOutbox'>,
  key: FieldKey,
  message: {
    orgId: string;
    accountId: string;
    email: string;
    code: string;
    expiresAt: Date;
    previousCodeSentAt: readonly Date[];
  },
): Promise<void> {
  const expiresAt = message.expiresAt.toISOString();
  const issuance = `${message.orgId}:${message.accountId}:${expiresAt}`;
  await enqueueTenantEmail(
    db,
    key,
    message.orgId,
    portalCodeEmail(message.email, message.code, issuance),
    {
      accountId: message.accountId,
      codeHash: hashOneTimeCode(message.accountId, message.code),
      expiresAt,
      previousCodeSentAt: message.previousCodeSentAt.map((sentAt) => sentAt.toISOString()),
    },
  );
}

export async function enqueuePlatformEmail(
  db: Pick<AdminTransaction, 'platformEmailOutbox'>,
  key: FieldKey,
  email: TransactionalEmail,
): Promise<void> {
  const payload = payloadFor(key, email, 'platform');
  await db.platformEmailOutbox.create({
    data: { ...payload, status: 'queued' },
    select: { id: true },
  });
}

export function openTenantEmail(key: FieldKey, orgId: string, sealed: string): QueuedEmail {
  return parsePayload(
    openField(key, sealed, { orgId, model: 'EmailOutbox', field: 'payloadSealed' }),
  );
}

export function openPlatformEmail(key: FieldKey, sealed: string): QueuedEmail {
  return parsePayload(
    openField(key, sealed, {
      orgId: 'platform',
      model: 'PlatformEmailOutbox',
      field: 'payloadSealed',
    }),
  );
}

function parsePayload(value: string): QueuedEmail {
  const parsed: unknown = JSON.parse(value);
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('to' in parsed) ||
    typeof parsed.to !== 'string' ||
    !('subject' in parsed) ||
    typeof parsed.subject !== 'string' ||
    !('text' in parsed) ||
    typeof parsed.text !== 'string' ||
    !('deliveryKey' in parsed) ||
    typeof parsed.deliveryKey !== 'string'
  ) {
    throw new Error('The encrypted email payload is invalid.');
  }
  if ('rejectionCleanup' in parsed) {
    const cleanup = parsed.rejectionCleanup;
    if (
      typeof cleanup !== 'object' ||
      cleanup === null ||
      !('accountId' in cleanup) ||
      typeof cleanup.accountId !== 'string' ||
      !('codeHash' in cleanup) ||
      typeof cleanup.codeHash !== 'string' ||
      !('expiresAt' in cleanup) ||
      typeof cleanup.expiresAt !== 'string' ||
      !('previousCodeSentAt' in cleanup) ||
      !Array.isArray(cleanup.previousCodeSentAt) ||
      !cleanup.previousCodeSentAt.every((sentAt) => typeof sentAt === 'string')
    ) {
      throw new Error('The encrypted email recovery payload is invalid.');
    }
  }
  return parsed as QueuedEmail;
}
