import { randomBytes } from 'node:crypto';
import { AI_DOCUMENT_READING_FLAG } from '@aos/shared';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { loadAiEnv } from '../../config/env';
import { runWithContext } from '../../platform/context';
import { createDatabase, type Database } from '../../platform/db/database';
import { GLOBAL_FLAG_TARGET, isOnGloballyAndForTenant } from '../../platform/flags/feature-flags';
import { RETRY_MAX_MS } from '../../platform/jobs/retry-policy';
import type { Scanner } from '../../platform/storage/clamav';
import { fakeScanner } from '../../test/fake-storage';
import { SYNTHETIC } from '../../test/synthetic';
import {
  buildSessionApp,
  createTestOrganisation,
  syntheticPhone,
  type SessionApp,
  type TestMember,
  type TestOrganisation,
} from '../../test/tenant-harness';
import { createAiGatewayDeps } from '../ai';

/**
 * The documents area's background jobs on the real database, through the
 * production wiring: the real routes queue them, the real runner claims them,
 * and the real gateway reads the real feature flags. Only the outside world is
 * fake: the file store, the virus scanner and the model provider's HTTP endpoint.
 *
 * The clean, malware and agreement paths of the upload check are proved in
 * documents.int.test.ts. This file proves the rest: a scan that never answers
 * leaves the file in quarantine and the check failed; the system is the audit
 * actor; and AI reading runs only for the organisation whose flag is on.
 */

const CHECK_MAX_ATTEMPTS = 6;

const ALL_FACTS = {
  'funding.route': 'savings',
  'sponsors.count': 1,
  'sponsors.income_sources': ['salary'],
  marital_status: 'single',
  'dependants.count': 0,
  'age.years': 20,
  'study_gap.months': 0,
  'employment.has_history': false,
  'visa_history.prior_refusal': false,
  'provider.type': 'university',
  'education.bachelor_completed': false,
  'education.foreign_qualification': false,
  'offer.received': true,
};

function field(key: string, value: string | null) {
  return {
    key,
    status: value === null ? 'not_present' : 'read',
    valueAsWritten: value,
    script: value === null ? null : 'latin',
    date: null,
    confidence: value === null ? null : 'high',
    page: value === null ? null : 1,
    region: null,
  };
}

/** What the fake model answers for a passport. Synthetic. */
const PASSPORT_ANSWER = {
  readability: 'readable',
  qualityNotes: [],
  instructionsFound: false,
  fields: [
    field('surname', 'ZERO'),
    field('given_names', 'SYNTHETIC STUDENT'),
    field('date_of_birth', null),
    field('passport_number', SYNTHETIC.passportNumber),
    field('date_of_issue', null),
    field('date_of_expiry', null),
    field('place_of_issue', null),
  ],
};

/** The provider's HTTP endpoint, faked at fetch. Counts calls so a test can prove none was made. */
const modelEndpoint = {
  calls: 0,
  fetch: (() => {
    modelEndpoint.calls += 1;
    return Promise.resolve(
      Response.json({
        stop_reason: 'end_turn',
        content: [{ type: 'text', text: JSON.stringify(PASSPORT_ANSWER) }],
        usage: { input_tokens: 2_000, output_tokens: 300 },
      }),
    );
  }) as typeof fetch,
};

/** A scanner that never answers in time, as clamd does when it is overloaded. */
const timingOutScanner: Scanner = async (source) => {
  const chunks: Uint8Array[] = [];
  for await (const chunk of source) chunks.push(chunk);
  return { verdict: 'failed', problem: 'timeout' };
};

let db: Database;
let session: SessionApp;
/** AI reading on for A: the global flag and A's tenant flag. */
let orgA: TestOrganisation;
/** AI reading off for B: the global flag is on, B's tenant flag is not set. */
let orgB: TestOrganisation;

async function call(
  member: TestMember,
  method: 'GET' | 'POST',
  url: string,
  body?: Record<string, unknown>,
) {
  session.signInAs(member);
  return session.request(method, url, body);
}

async function send<T>(
  member: TestMember,
  method: 'GET' | 'POST',
  url: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const response = await call(member, method, url, body);
  if (response.statusCode !== 200) {
    throw new Error(`${method} ${url}: ${String(response.statusCode)} ${response.body}`);
  }
  return response.json<T>();
}

/** A student with a checklist, and the ID of the passport item. */
async function studentWithPassportItem(
  org: TestOrganisation,
): Promise<{ studentId: string; itemId: string }> {
  const { studentId } = await send<{ studentId: string }>(org.owner, 'POST', '/students', {
    fullName: SYNTHETIC.studentName,
    phone: syntheticPhone(),
    branchId: org.branchId,
    destinationCountry: 'AU',
    counsellorMemberId: org.counsellor.memberId,
  });
  await send(org.owner, 'POST', `/students/${studentId}/checklist`, { facts: ALL_FACTS });
  const checklist = await send<{ checklist: { items: { id: string; documentType: string }[] } }>(
    org.owner,
    'GET',
    `/students/${studentId}/checklist`,
  );
  const item = checklist.checklist.items.find((each) => each.documentType === 'np.passport');
  if (!item) throw new Error('no passport item');
  return { studentId, itemId: item.id };
}

/** Plays the browser: take a ticket, put the file, complete. Returns the document and its key. */
async function putAndComplete(
  member: TestMember,
  studentId: string,
  itemId: string,
): Promise<{ documentId: string; quarantineKey: string }> {
  const ticket = await send<{ documentId: string; fields: Record<string, string> }>(
    member,
    'POST',
    `/students/${studentId}/checklist/items/${itemId}/upload-ticket`,
  );
  const quarantineKey = ticket.fields.public_id ?? '';
  session.storage.put(quarantineKey);
  const received = await send<{ outcome: string }>(
    member,
    'POST',
    `/students/${studentId}/documents/${ticket.documentId}/complete`,
  );
  expect(received.outcome).toBe('pending');
  return { documentId: ticket.documentId, quarantineKey };
}

async function checkOutcome(member: TestMember, studentId: string, documentId: string) {
  return send<{ outcome: string }>(
    member,
    'GET',
    `/students/${studentId}/documents/${documentId}/check`,
  );
}

async function auditOf(org: TestOrganisation, resourceId: string) {
  return runWithContext({ requestId: 'test', actor: org.owner.actor }, () =>
    db.tenant.auditEvent.findMany({
      where: { resourceId },
      select: { action: true, actorKind: true, actorUserId: true, onBehalfOfUserId: true },
      orderBy: { occurredAt: 'asc' },
    }),
  );
}

async function jobsOn(org: TestOrganisation, resourceId: string) {
  return runWithContext({ requestId: 'test', actor: org.owner.actor }, () =>
    db.tenant.job.findMany({
      where: { resourceId },
      select: { kind: true, status: true, attempts: true, lastErrorCode: true },
      orderBy: { id: 'asc' },
    }),
  );
}

async function setFlag(targetOrganisationId: string, enabled: boolean): Promise<void> {
  const scope = targetOrganisationId === GLOBAL_FLAG_TARGET ? 'global' : 'tenant';
  const changedByStaffId = randomBytes(12).toString('hex');
  await db.global.featureFlag.upsert({
    where: { key_targetOrganisationId: { key: AI_DOCUMENT_READING_FLAG, targetOrganisationId } },
    create: {
      key: AI_DOCUMENT_READING_FLAG,
      scope,
      targetOrganisationId,
      enabled,
      changedByStaffId,
    },
    update: { enabled, changedByStaffId },
  });
}

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  const ai = createAiGatewayDeps({
    database: db,
    env: loadAiEnv({
      ANTHROPIC_API_KEY: 'synthetic-key',
      AI_MONTHLY_BUDGET_MINOR_UNITS: '1000000',
    }),
    fetch: modelEndpoint.fetch,
    isFeatureOn: (key, orgId) => isOnGloballyAndForTenant(db.global, key, orgId),
    // Consent is area 8. Here it is recorded, so the flag is the only thing that differs.
    hasAiConsent: () => Promise.resolve(true),
  });
  session = await buildSessionApp(db, { ai });
  orgA = await createTestOrganisation(db, 'document-jobs-a');
  orgB = await createTestOrganisation(db, 'document-jobs-b');
  // The global flag is shared by every run against this database. A new
  // organisation has no tenant flag, so turning it on changes no other test.
  await setFlag(GLOBAL_FLAG_TARGET, true);
  await setFlag(orgA.orgId, true);
});

afterAll(async () => {
  expect(session.jobFaults).toEqual([]);
  await session.app.close();
  await db.disconnect();
});

describe('the upload check when the scanner does not answer', () => {
  let studentId = '';
  let documentId = '';
  let quarantineKey = '';

  it('keeps the file pending and in quarantine while the check is retried', async () => {
    const student = await studentWithPassportItem(orgB);
    studentId = student.studentId;
    session.setScanner(timingOutScanner);
    ({ documentId, quarantineKey } = await putAndComplete(orgB.manager, studentId, student.itemId));
    await session.runJobs(orgB.orgId);

    expect((await checkOutcome(orgB.manager, studentId, documentId)).outcome).toBe('pending');
    expect(session.storage.files.has(quarantineKey)).toBe(true);
    expect(await jobsOn(orgB, documentId)).toEqual([
      { kind: 'document.check', status: 'queued', attempts: 1, lastErrorCode: 'check_unfinished' },
    ]);
  });

  it('gives up after its last attempt, reports failed, and never releases the file', async () => {
    for (let attempt = 2; attempt <= CHECK_MAX_ATTEMPTS; attempt += 1) {
      session.clock.advance(RETRY_MAX_MS);
      await session.runJobs(orgB.orgId);
    }
    expect((await checkOutcome(orgB.manager, studentId, documentId)).outcome).toBe('failed');
    expect(await jobsOn(orgB, documentId)).toEqual([
      expect.objectContaining({ status: 'failed', attempts: CHECK_MAX_ATTEMPTS }),
    ]);
    expect(session.storage.files.has(quarantineKey)).toBe(true);
    const actions = (await auditOf(orgB, documentId)).map((event) => event.action);
    expect(actions).not.toContain('document.release');
  });

  it('checks again when the person completes the upload again, and releases a clean file', async () => {
    session.setScanner(fakeScanner);
    const again = await send<{ outcome: string }>(
      orgB.manager,
      'POST',
      `/students/${studentId}/documents/${documentId}/complete`,
    );
    expect(again.outcome).toBe('pending');
    await session.runJobs(orgB.orgId);
    expect((await checkOutcome(orgB.manager, studentId, documentId)).outcome).toBe('clean');
    expect(session.storage.files.has(quarantineKey)).toBe(false);
  });

  it('names the system as the actor of the check, and the uploader it acted for', async () => {
    const events = await auditOf(orgB, documentId);
    const bySystem = events.filter((event) => event.actorKind === 'system');
    expect(bySystem.map((event) => event.action)).toEqual([
      'document.check_clean',
      'document.release',
    ]);
    for (const event of bySystem) {
      expect(event.onBehalfOfUserId).toBe(orgB.manager.actor.userId);
      expect(event.actorUserId).not.toBe(orgB.manager.actor.userId);
    }
  });
});

describe('AI reading behind the feature flag', () => {
  const ofA = { student: '', document: '' };
  const ofB = { student: '', document: '' };

  it('reads A’s passport after its clean release, then compares A’s documents', async () => {
    const student = await studentWithPassportItem(orgA);
    ofA.student = student.studentId;
    const callsBefore = modelEndpoint.calls;
    ofA.document = (await putAndComplete(orgA.manager, ofA.student, student.itemId)).documentId;
    await session.runJobs(orgA.orgId);

    expect(modelEndpoint.calls - callsBefore).toBe(1);
    const view = await send<{
      aiReading: { available: boolean };
      documents: { documentId: string; extraction: unknown; reading?: unknown }[];
    }>(orgA.manager, 'GET', `/students/${ofA.student}/document-ai`);
    expect(view.aiReading.available).toBe(true);
    const passport = view.documents.find((each) => each.documentId === ofA.document);
    expect(passport?.extraction).not.toBeNull();
    expect(passport?.reading ?? null).toBeNull();
    const kinds = [...(await jobsOn(orgA, ofA.document)), ...(await jobsOn(orgA, ofA.student))].map(
      (job) => [job.kind, job.status],
    );
    expect(kinds).toEqual([
      ['document.check', 'succeeded'],
      ['document.extract', 'succeeded'],
      ['document.compare', 'succeeded'],
    ]);
    const studentEvents = await auditOf(orgA, ofA.student);
    expect(studentEvents).toContainEqual(
      expect.objectContaining({ action: 'consistency.run', actorKind: 'system' }),
    );
  });

  it('queues a reading A asks for, once, however often it is asked', async () => {
    const first = await send<{ status: string }>(
      orgA.manager,
      'POST',
      `/students/${ofA.student}/documents/${ofA.document}/read`,
    );
    const second = await send<{ status: string }>(
      orgA.manager,
      'POST',
      `/students/${ofA.student}/documents/${ofA.document}/read`,
    );
    expect([first.status, second.status]).toEqual(['queued', 'queued']);
    const extracts = (await jobsOn(orgA, ofA.document)).filter(
      (job) => job.kind === 'document.extract' && job.status === 'queued',
    );
    expect(extracts).toHaveLength(1);
    const callsBefore = modelEndpoint.calls;
    await session.runJobs(orgA.orgId);
    expect(modelEndpoint.calls - callsBefore).toBe(1);
  });

  it('does not read B’s passport after release, because B’s flag is not on', async () => {
    const student = await studentWithPassportItem(orgB);
    ofB.student = student.studentId;
    const callsBefore = modelEndpoint.calls;
    ofB.document = (await putAndComplete(orgB.manager, ofB.student, student.itemId)).documentId;
    await session.runJobs(orgB.orgId);

    expect(modelEndpoint.calls).toBe(callsBefore);
    expect((await jobsOn(orgB, ofB.document)).map((job) => job.kind)).toEqual(['document.check']);
  });

  it('tells B AI reading is turned off, before any other reason', async () => {
    const view = await send<{ aiReading: { available: boolean; reason: string | null } }>(
      orgB.manager,
      'GET',
      `/students/${ofB.student}/document-ai`,
    );
    expect(view.aiReading).toMatchObject({ available: false, reason: 'turned_off' });
  });

  it('refuses B’s request to read, queuing nothing and calling no model', async () => {
    const callsBefore = modelEndpoint.calls;
    const response = await call(
      orgB.manager,
      'POST',
      `/students/${ofB.student}/documents/${ofB.document}/read`,
    );
    expect(response.json()).toMatchObject({ error: { code: 'ai_unavailable' } });
    expect((await jobsOn(orgB, ofB.document)).map((job) => job.kind)).toEqual(['document.check']);
    await session.runJobs(orgB.orgId);
    expect(modelEndpoint.calls).toBe(callsBefore);
  });

  it('turns reading off for A too when the global flag goes off', async () => {
    await setFlag(GLOBAL_FLAG_TARGET, false);
    try {
      const view = await send<{ aiReading: { reason: string | null } }>(
        orgA.manager,
        'GET',
        `/students/${ofA.student}/document-ai`,
      );
      expect(view.aiReading.reason).toBe('turned_off');
    } finally {
      await setFlag(GLOBAL_FLAG_TARGET, true);
    }
  });
});
