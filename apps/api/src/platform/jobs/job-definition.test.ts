import { describe, expect, it } from 'vitest';
import { createFakeJobDatabase, objectId } from '../../test/fake-job-database';
import { runWithContext } from '../context';
import type { TenantTransaction } from '../db/database';
import {
  createJobRegistry,
  defineJob,
  handleJob,
  JobError,
  parseJobPayload,
} from './job-definition';
import { enqueueJob } from './job-queue';
import { retryDelayMs, RETRY_BASE_MS, RETRY_MAX_MS } from './retry-policy';
import { systemActor } from './system-actor';

const CHECK = defineJob({
  kind: 'synthetic.check',
  payloadIds: ['studentId', 'documentId'],
  resourceType: 'document',
  resourceKey: 'documentId',
  maxAttempts: 3,
});

describe('defineJob', () => {
  it.each([
    ['a kind without an area', { kind: 'check' }],
    ['a kind with capitals', { kind: 'Document.Check' }],
    ['no attempts', { maxAttempts: 0 }],
    ['a resource key outside the payload', { resourceKey: 'other' }],
  ])('refuses %s', (_case, change) => {
    expect(() => defineJob({ ...CHECK, ...change } as typeof CHECK)).toThrow();
  });
});

describe('parseJobPayload', () => {
  const studentId = objectId();
  const documentId = objectId();

  it('accepts exactly the kind’s IDs', () => {
    expect(parseJobPayload(CHECK, { studentId, documentId })).toEqual({ studentId, documentId });
  });

  it.each([
    ['an extra field', { studentId, documentId, note: 'SYNTHETIC' }],
    ['text in place of an ID', { studentId, documentId: 'SYNTHETIC-PASSPORT-000' }],
    ['a missing ID', { studentId }],
    ['a number', { studentId, documentId: 1 }],
  ])('refuses %s', (_case, payload) => {
    expect(parseJobPayload(CHECK, payload)).toBeUndefined();
  });
});

describe('JobError', () => {
  it('takes a plain code', () => {
    expect(new JobError('check_unfinished', true)).toMatchObject({ code: 'check_unfinished' });
  });

  it('refuses a sentence or a value as a code', () => {
    expect(() => new JobError('Passport SYNTHETIC-PASSPORT-000 unreadable', false)).toThrow();
  });
});

describe('createJobRegistry', () => {
  it('refuses two handlers for one kind', () => {
    const job = handleJob(CHECK, () => Promise.resolve());
    expect(() => createJobRegistry([job, job])).toThrow();
  });
});

describe('retryDelayMs', () => {
  it.each([
    [1, RETRY_BASE_MS],
    [2, RETRY_BASE_MS * 2],
    [3, RETRY_BASE_MS * 4],
    [30, RETRY_MAX_MS],
  ])('waits after attempt %i', (attempt, expected) => {
    expect(retryDelayMs(attempt)).toBe(expected);
  });
});

describe('enqueueJob', () => {
  const orgId = objectId();
  const origin = { orgId, userId: objectId(), requestId: 'synthetic-request' };

  it('queues the job for the organisation with its resource, attempts and who asked', async () => {
    const fake = createFakeJobDatabase([orgId]);
    const studentId = objectId();
    const documentId = objectId();
    const runAfter = new Date('2026-12-06T10:00:00.000Z');
    await runWithContext({ requestId: 'test', actor: systemActor(orgId) }, () =>
      enqueueJob(
        fake.tenant as unknown as TenantTransaction,
        origin,
        CHECK,
        { studentId, documentId },
        runAfter,
      ),
    );
    expect(fake.rows).toEqual([
      expect.objectContaining({
        orgId,
        kind: 'synthetic.check',
        payload: { studentId, documentId },
        resourceType: 'document',
        resourceId: documentId,
        maxAttempts: 3,
        status: 'queued',
        runAfter,
        enqueuedByUserId: origin.userId,
      }),
    ]);
  });

  it('refuses a payload that does not match the kind', async () => {
    const fake = createFakeJobDatabase([orgId]);
    await expect(
      runWithContext({ requestId: 'test', actor: systemActor(orgId) }, () =>
        enqueueJob(
          fake.tenant as unknown as TenantTransaction,
          origin,
          CHECK,
          { studentId: objectId(), documentId: 'SYNTHETIC' },
          new Date(),
        ),
      ),
    ).rejects.toThrow();
    expect(fake.rows).toEqual([]);
  });
});
