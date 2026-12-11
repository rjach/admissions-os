import { randomBytes } from 'node:crypto';
import type { Role } from '@aos/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { Logger } from 'pino';
import { runWithContext, type Actor } from '../platform/context';
import type { Database } from '../platform/db/database';
import type { AiGatewayDeps } from '../modules/ai';
import { complianceJobs, complianceRecurringJobs } from '../modules/compliance';
import { documentJobs } from '../modules/documents';
import { messagingJobs, type WhatsAppSetup } from '../modules/messaging';
import { deriveFieldKey } from '../platform/field-encryption';
import { organisationDataJobs } from '../modules/organisation-data';
import { createJobRegistry, createJobRunner, DEFAULT_JOB_RUNNER_OPTIONS } from '../platform/jobs';
import { createLogger } from '../platform/logger';
import type { Scanner } from '../platform/storage/clamav';
import {
  buildAuthApp,
  documentTestDependencies,
  FROM_WEB_APP,
  TestClock,
  uniqueSuffix,
} from './auth-harness';
import { createFakeStorage, fakeScanner, type FakeStorage } from './fake-storage';
import { sessionOf } from './session-actor';

/**
 * Organisations with members, on the real database, and the real app with a
 * session resolver the test sets. Sign-in itself is proved in auth-flow.int.test.ts;
 * these tests are about what one signed-in person can reach.
 */

export interface TestMember {
  actor: Actor;
  memberId: string;
}

export interface TestOrganisation {
  orgId: string;
  branchId: string;
  owner: TestMember;
  counsellor: TestMember;
  manager: TestMember;
  officer: TestMember;
  frontDesk: TestMember;
  /** Finance in the organisation's first branch (fees, Release 1 area 6). */
  finance: TestMember;
}

function objectId(): string {
  return randomBytes(12).toString('hex');
}

async function addMember(
  db: Database,
  orgId: string,
  role: Role,
  branchIds: string[],
): Promise<TestMember> {
  const actor: Actor = { userId: objectId(), orgId, role, branchIds };
  const membership = await runWithContext({ requestId: 'harness', actor }, () =>
    db.tenant.membership.create({
      data: {
        orgId,
        userId: actor.userId,
        role,
        displayName: `Synthetic ${role}`,
        branchIds,
        status: 'active',
        inviteResentAt: [],
      },
      select: { id: true },
    }),
  );
  return { actor, memberId: membership.id };
}

/** A new organisation with one branch and one active member per staff role. */
export async function createTestOrganisation(
  db: Database,
  label: string,
): Promise<TestOrganisation> {
  const organisation = await db.global.organisation.create({
    data: { name: `Synthetic ${label}`, slug: `${label}-${uniqueSuffix()}`, countryCode: 'NP' },
    select: { id: true },
  });
  const orgId = organisation.id;
  const seedActor: Actor = { userId: objectId(), orgId, role: 'owner', branchIds: [] };
  const branch = await runWithContext({ requestId: 'harness', actor: seedActor }, () =>
    db.tenant.branch.create({ data: { orgId, name: 'Main' }, select: { id: true } }),
  );
  const branches = [branch.id];
  return {
    orgId,
    branchId: branch.id,
    owner: await addMember(db, orgId, 'owner', []),
    manager: await addMember(db, orgId, 'branch_manager', branches),
    counsellor: await addMember(db, orgId, 'counsellor', branches),
    officer: await addMember(db, orgId, 'documentation_officer', branches),
    frontDesk: await addMember(db, orgId, 'front_desk', branches),
    finance: await addMember(db, orgId, 'finance', branches),
  };
}

export interface SessionApp {
  app: FastifyInstance;
  clock: TestClock;
  /** The in-memory document store behind the app. The test plays the browser with it. */
  storage: FakeStorage;
  /** Who the next request comes from. Null for no session. */
  signInAs: (member: TestMember | null) => void;
  request: (
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    body?: Record<string, unknown>,
  ) => Promise<LightMyRequestResponse>;
  /**
   * Runs the background jobs due in these organisations, as a worker would,
   * one after another until none is due. Only the named organisations are
   * polled: the test database holds every earlier run's.
   *
   * @returns How many jobs ran
   */
  runJobs: (...orgIds: string[]) => Promise<number>;
  /** Errors the job runner reported. A test that expects none checks this is empty. */
  jobFaults: unknown[];
  /** The scanner the jobs use. A test may replace it, for example with one that times out. */
  setScanner: (scanner: Scanner) => void;
}

/** The real app and routes on the real database, with the acting person set by the test. */
export async function buildSessionApp(
  db: Database,
  options: {
    logger?: Logger;
    encryptionKey?: Buffer;
    ai?: AiGatewayDeps;
    /** Whether the runner starts recurring jobs (the daily compliance run). Off: other tests count jobs. */
    recurring?: boolean;
    /** WhatsApp routes and jobs. Default: off. */
    whatsApp?: WhatsAppSetup;
  } = {},
): Promise<SessionApp> {
  const clock = new TestClock();
  const storage = createFakeStorage();
  const encryptionKey = options.encryptionKey ?? randomBytes(32);
  const logger = options.logger ?? createLogger({ level: 'silent', pretty: false });
  let current: Actor | null = null;
  let scanner: Scanner = fakeScanner;
  const jobFaults: unknown[] = [];
  const app = await buildAuthApp(db, clock, {
    storage: storage.storage,
    resolveSession: () => Promise.resolve(sessionOf(current)),
    logger,
    encryptionKey,
    ...(options.ai ? { ai: options.ai } : {}),
    ...(options.whatsApp ? { whatsApp: options.whatsApp } : {}),
  });
  const jobs = createJobRegistry([
    ...documentJobs({
      storage: storage.storage,
      scan: (source) => scanner(source),
      logger,
      fieldKey: deriveFieldKey(encryptionKey),
      ...(options.ai ? { ai: options.ai } : {}),
    }),
    ...complianceJobs({ storage: storage.storage, scan: (source) => scanner(source), logger }),
    ...organisationDataJobs({
      storage: storage.storage,
      fieldKey: deriveFieldKey(encryptionKey),
    }),
    ...messagingJobs({
      setup: options.whatsApp ?? { mode: 'off' },
      fieldKey: deriveFieldKey(encryptionKey),
      packs: (await documentTestDependencies(logger)).packs,
      ...(options.ai ? { ai: options.ai } : {}),
    }),
  ]);
  const runJobs = (...orgIds: string[]) =>
    createJobRunner(
      {
        db,
        jobs,
        logger,
        reportError: (error) => {
          jobFaults.push(error);
          return Promise.resolve();
        },
        clock: clock.now,
        organisationIds: () => Promise.resolve(orgIds),
        ...(options.recurring ? { recurring: complianceRecurringJobs } : {}),
      },
      { ...DEFAULT_JOB_RUNNER_OPTIONS, workerId: 'integration-test' },
    ).runDue();
  return {
    app,
    clock,
    storage,
    runJobs,
    jobFaults,
    setScanner: (next) => {
      scanner = next;
    },
    signInAs: (member) => {
      current = member?.actor ?? null;
    },
    request: (method, url, body) =>
      app.inject({
        method,
        url: `/api${url}`,
        headers: FROM_WEB_APP,
        ...(body ? { payload: body } : {}),
      }),
  };
}

/** A synthetic phone number unique to this run, so leads never collide across runs. */
export function syntheticPhone(): string {
  const digits = randomBytes(5).readUIntBE(0, 5).toString().padStart(9, '0').slice(-9);
  return `9${digits}`;
}

/**
 * Records a signed service agreement directly, for tests about what the
 * onboarding gate unlocks. The real path (generate, upload the signed copy,
 * check it) is proved in modules/documents/documents.int.test.ts.
 */
export async function recordSignedAgreement(
  db: Database,
  org: TestOrganisation,
  studentId: string,
): Promise<void> {
  const now = new Date();
  await runWithContext({ requestId: 'harness', actor: org.owner.actor }, () =>
    db.tenant.serviceAgreement.create({
      data: {
        orgId: org.orgId,
        studentId,
        templateId: objectId(),
        templateVersionId: objectId(),
        templateVersion: 1,
        renderedText: 'Synthetic agreement text',
        renderedSha256: '0'.repeat(64),
        status: 'signed',
        generatedByMemberId: org.owner.memberId,
        generatedAt: now,
        signedAt: now,
        signatureMethod: 'signed_copy_upload',
      },
      select: { id: true },
    }),
  );
}

/**
 * Records a current consent directly, for tests about what the onboarding
 * gate unlocks. The real paths (the portal, and paper consent recorded by
 * staff) are proved in modules/portal/portal.int.test.ts.
 */
export async function recordCurrentConsent(
  db: Database,
  org: TestOrganisation,
  studentId: string,
): Promise<void> {
  await runWithContext({ requestId: 'harness', actor: org.owner.actor }, () =>
    db.tenant.consentRecord.create({
      data: {
        orgId: org.orgId,
        studentId,
        noticeVersion: 'synthetic-notice',
        servicePurposeAccepted: true,
        crossBorderAccepted: true,
        aiReadingAccepted: false,
        givenBy: 'student',
        channel: 'paper',
        recordedByMemberId: org.owner.memberId,
        acceptedAt: new Date(),
      },
      select: { id: true },
    }),
  );
}
