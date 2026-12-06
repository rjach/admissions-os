import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createDatabase, type Database } from '../db/database';
import { claimAttempt, LOCKOUT_MS, MAX_FAILED_ATTEMPTS, settleFailedAttempt } from './lockout';

/**
 * Attempts are claimed in the database before a password or code is checked,
 * so parallel guesses cannot all be checked before the count catches up.
 */

let db: Database;
const now = new Date();

async function newUser(): Promise<string> {
  const user = await db.global.user.create({
    data: {
      email: `lockout-${Date.now().toString()}-${Math.floor(performance.now()).toString()}@synthetic.invalid`,
      name: 'Synthetic Person',
    },
    select: { id: true },
  });
  return user.id;
}

beforeAll(() => {
  db = createDatabase(inject('databaseUrl'));
});

afterAll(async () => {
  await db.disconnect();
});

describe('claimAttempt', () => {
  it('lets at most five of ten parallel attempts be checked', async () => {
    const userId = await newUser();
    const claims = await Promise.all(
      Array.from({ length: 10 }, () => claimAttempt(db.global, userId, now)),
    );
    expect(claims.filter(Boolean)).toHaveLength(MAX_FAILED_ATTEMPTS);
  });

  it('refuses every claim while locked, and allows one after the lock ends', async () => {
    const userId = await newUser();
    for (let attempt = 0; attempt < MAX_FAILED_ATTEMPTS; attempt++) {
      await claimAttempt(db.global, userId, now);
    }
    expect(await settleFailedAttempt(db.global, userId, now)).toBe(true);
    expect(await claimAttempt(db.global, userId, now)).toBe(false);
    expect(await claimAttempt(db.global, userId, new Date(now.getTime() + LOCKOUT_MS))).toBe(true);
  });
});
