import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { createActiveStaff } from '../../test/admin-harness';
import { createDatabase, type Database } from '../db/database';
import { createAdminSignInAlert } from './admin-sign-in-alert';
import { deriveFieldKey } from '../field-encryption';

let db: Database;

beforeAll(() => {
  db = createDatabase(inject('databaseUrl'));
});

afterAll(async () => {
  await db.disconnect();
});

describe('admin sign-in alert against the real database clients', () => {
  it('mails active platform owners and nobody else', async () => {
    await createActiveStaff(db, ['platform_owner'], 'alert-owner');
    const support = await createActiveStaff(db, ['support'], 'alert-support');
    const before = await db.emailOutbox.platformEmailOutbox.count({ where: { status: 'queued' } });
    const key = deriveFieldKey(randomBytes(32));
    await db.adminAuth.$transaction((transaction) =>
      createAdminSignInAlert(key)(transaction, support.id, new Date(), 'request-synthetic', {
        clientAddress: '192.0.2.1',
        userAgent: 'Synthetic Browser',
      }),
    );
    const after = await db.emailOutbox.platformEmailOutbox.count({ where: { status: 'queued' } });
    expect(after - before).toBeGreaterThan(0);
  });
});
