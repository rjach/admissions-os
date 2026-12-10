import { ORGANISATION_EXPORT_KEEP_DAYS } from '@aos/shared';
import { recordAudit, systemAuditActor } from '../../platform/audit/audit';
import { TenantContextMissingError } from '../../platform/context';
import { TenantScopeError } from '../../platform/db/tenant-scope';
import type { FieldKey } from '../../platform/field-encryption';
import {
  enqueueJob,
  handleJob,
  JobError,
  type JobContext,
  type JobPayload,
  type RegisteredJob,
} from '../../platform/jobs';
import { exportKeyFor, type DocumentStorage } from '../../platform/storage/storage';
import { buildOrganisationExport } from './export-archive';
import {
  ORGANISATION_EXPORT_EXPIRE_JOB,
  ORGANISATION_EXPORT_JOB,
} from './organisation-data-job-kinds';

/**
 * `organisation.export` builds the zip and stores it; `organisation.export_expire`
 * deletes it 7 days later. Both run as the system in the organisation that
 * asked, with the tenant client the runner gives them.
 */

const DAY_MS = 24 * 60 * 60_000;
const RESOURCE_TYPE = 'organisation_data_request';
const FAILED_WITHOUT_CODE = 'export_failed';
const BUILDING_STATUSES = new Set(['requested', 'in_progress']);

type ExportJobContext = JobContext<JobPayload<'organisationDataRequestId'>>;

export interface OrganisationDataJobDependencies {
  storage: DocumentStorage;
  /** Opens sealed values, only for an export whose owner included them. */
  fieldKey: FieldKey;
}

/** Whether the runner will give up on the job after this failure. */
function isFinalFailure(context: ExportJobContext, error: unknown): boolean {
  if (error instanceof JobError && !error.retry) return true;
  return context.job.attempt >= context.job.maxAttempts;
}

/**
 * On the last attempt, records the request as failed with a plain code, so
 * the owner sees it and can ask again. Earlier failures leave it in progress
 * for the retry. Tenant guard errors are bugs: nothing is written for them.
 */
async function recordFinalFailure(
  context: ExportJobContext,
  requestId: string,
  error: unknown,
): Promise<void> {
  if (error instanceof TenantScopeError || error instanceof TenantContextMissingError) return;
  if (!isFinalFailure(context, error)) return;
  const failureCode = error instanceof JobError ? error.code : FAILED_WITHOUT_CODE;
  await context.db.$transaction(async (transaction) => {
    await context.holdLeaseIn(transaction);
    await transaction.organisationDataRequest.update({
      where: { id: requestId },
      data: { status: 'failed', failureCode },
      select: { id: true },
    });
    await recordAudit(
      transaction,
      systemAuditActor(context.job.orgId, context.enqueuedByUserId),
      context.requestId,
      { action: 'organisation.export_failed', resourceType: RESOURCE_TYPE, resourceId: requestId },
    );
  });
}

async function completeWithoutChange(context: ExportJobContext): Promise<void> {
  await context.db.$transaction((transaction) => context.completeIn(transaction));
}

/** @returns The job, for server.ts's job list */
export function organisationExportJob(
  dependencies: OrganisationDataJobDependencies,
): RegisteredJob {
  return handleJob(ORGANISATION_EXPORT_JOB, async (context) => {
    const { db, job, payload } = context;
    const request = await db.organisationDataRequest.findUnique({
      where: { id: payload.organisationDataRequestId },
      select: { id: true, kind: true, status: true, includeSealedValues: true },
    });
    if (request?.kind !== 'export') throw new JobError('request_missing', false);
    // Already built, or failed for good: a repeated job changes nothing.
    if (!BUILDING_STATUSES.has(request.status)) return completeWithoutChange(context);

    await db.$transaction(async (transaction) => {
      await context.holdLeaseIn(transaction);
      await transaction.organisationDataRequest.update({
        where: { id: request.id },
        data: { status: 'in_progress' },
        select: { id: true },
      });
    });

    const storageKey = exportKeyFor(job.orgId, request.id);
    let summary;
    try {
      summary = await buildOrganisationExport({
        db,
        storage: dependencies.storage,
        orgId: job.orgId,
        requestId: request.id,
        storageKey,
        generatedAt: context.now(),
        signal: context.signal,
        ...(request.includeSealedValues === true
          ? { sealedValues: { fieldKey: dependencies.fieldKey } }
          : {}),
      });
    } catch (error) {
      await recordFinalFailure(context, request.id, error);
      throw error;
    }

    const readyAt = context.now();
    const expiresAt = new Date(readyAt.getTime() + ORGANISATION_EXPORT_KEEP_DAYS * DAY_MS);
    await db.$transaction(async (transaction) => {
      await transaction.organisationDataRequest.update({
        where: { id: request.id },
        data: {
          status: 'ready',
          exportStorageKey: storageKey,
          exportBytes: summary.bytes,
          exportReadyAt: readyAt,
          exportExpiresAt: expiresAt,
        },
        select: { id: true },
      });
      await recordAudit(
        transaction,
        systemAuditActor(job.orgId, context.enqueuedByUserId),
        context.requestId,
        {
          action: 'organisation.export_ready',
          resourceType: RESOURCE_TYPE,
          resourceId: request.id,
        },
      );
      await enqueueJob(
        transaction,
        { orgId: job.orgId, userId: null, requestId: context.requestId },
        ORGANISATION_EXPORT_EXPIRE_JOB,
        { organisationDataRequestId: request.id },
        expiresAt,
      );
      await context.completeIn(transaction);
    });
    context.logger.info(
      {
        jobId: job.id,
        orgId: job.orgId,
        organisationDataRequestId: request.id,
        bytes: summary.bytes,
        documentCount: summary.documentCount,
        sealedValues: request.includeSealedValues === true,
        unopenedSealedValues: summary.unopenedSealedValues,
      },
      'organisation export ready',
    );
    if (summary.unopenedSealedValues > 0) {
      // Listed by record ID in the zip's manifest; here only the count.
      context.logger.warn(
        {
          jobId: job.id,
          orgId: job.orgId,
          organisationDataRequestId: request.id,
          code: 'sealed_values_not_opened',
          count: summary.unopenedSealedValues,
        },
        'organisation export left sealed values it could not open',
      );
    }
  });
}

/** @returns The job, for server.ts's job list */
export function organisationExportExpireJob(
  dependencies: OrganisationDataJobDependencies,
): RegisteredJob {
  return handleJob(ORGANISATION_EXPORT_EXPIRE_JOB, async (context) => {
    const { db, job, payload } = context;
    const request = await db.organisationDataRequest.findUnique({
      where: { id: payload.organisationDataRequestId },
      select: {
        id: true,
        kind: true,
        status: true,
        exportStorageKey: true,
        exportExpiresAt: true,
      },
    });
    if (request?.kind !== 'export') throw new JobError('request_missing', false);
    if (request.status !== 'ready') return completeWithoutChange(context);
    const expiresAt = request.exportExpiresAt?.getTime() ?? 0;
    if (expiresAt > context.now().getTime()) throw new JobError('export_not_due', true);

    if (request.exportStorageKey) {
      try {
        await dependencies.storage.removeExport({
          orgId: job.orgId,
          storageKey: request.exportStorageKey,
        });
      } catch (error) {
        if (error instanceof TenantScopeError) throw error;
        // The store's error is dropped: it can carry a vendor payload.
        throw new JobError('export_not_removed', true, { report: true });
      }
    }
    await db.$transaction(async (transaction) => {
      await transaction.organisationDataRequest.update({
        where: { id: request.id },
        data: { status: 'completed', exportDeletedAt: context.now() },
        select: { id: true },
      });
      await recordAudit(transaction, systemAuditActor(job.orgId, null), context.requestId, {
        action: 'organisation.export_deleted',
        resourceType: RESOURCE_TYPE,
        resourceId: request.id,
      });
      await context.completeIn(transaction);
    });
    context.logger.info(
      { jobId: job.id, orgId: job.orgId, organisationDataRequestId: request.id },
      'organisation export deleted',
    );
  });
}

/**
 * The module's jobs, for server.ts's runner.
 *
 * @param dependencies - Storage for the export files
 */
export function organisationDataJobs(
  dependencies: OrganisationDataJobDependencies,
): RegisteredJob[] {
  return [organisationExportJob(dependencies), organisationExportExpireJob(dependencies)];
}
