import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { createActiveStaff } from '../../test/admin-harness';
import { createDatabase, type Database } from '../db/database';
import { createAdminSignInAlert } from './admin-sign-in-alert';
import type { TransactionalEmail } from './resend-email';

let db: Database;

beforeAll(() => {
  db = createDatabase(inject('databaseUrl'));
});

afterAll(async () => {
  await db.disconnect();
});

describe('admin sign-in alert against the real database clients', () => {
  it('mails active platform owners and nobody else', async () => {
    const owner = await createActiveStaff(db, ['platform_owner'], 'alert-owner');
    const support = await createActiveStaff(db, ['support'], 'alert-support');
    const send = vi.fn((_message: TransactionalEmail) => Promise.resolve('accepted' as const));

    await createAdminSignInAlert(db, { send })(support.id, new Date(), 'request-synthetic');

    const recipients = send.mock.calls.map(([message]) => message.to);
    expect(recipients).toContain(owner.email);
    expect(recipients).not.toContain(support.email);
  });
});
