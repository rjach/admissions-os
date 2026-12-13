import { dueLicenceReminder, utcDateOf, type LicenceReminderThreshold } from '@aos/shared';
import { recordAudit, SYSTEM_ACTOR_ID, systemAuditActor } from '../../platform/audit/audit';
import type { TenantTransaction } from '../../platform/db/database';
import {
  defineJob,
  ensureJobQueued,
  handleJob,
  type JobContext,
  type JobPayload,
  type RecurringJob,
  type RegisteredJob,
} from '../../platform/jobs';
import {
  COMPLIANCE_DOCUMENT_CHECK_JOB,
  runComplianceDocumentCheck,
  type ComplianceCheckDependencies,
} from './compliance-documents.service';
import { OPEN_BRANCH, unset } from './compliance-work';

/**
 * The compliance area's background jobs, for server.ts to register:
 *
 * - `compliance.document_check`: the upload check of a compliance file.
 * - `compliance.daily`: once a day per organisation, creates the owner's
 *   licence renewal tasks at 90, 60 and 30 days before expiry and on expiry.
 *   Each run queues the next one; the runner starts it for any organisation
 *   that has none pending, including a new one. A `LicenceReminder` row per
 *   licence, threshold and expiry date (unique) means a rerun creates nothing
 *   twice, and a renewed licence with a new date is reminded afresh.
 */

export const COMPLIANCE_DAILY_JOB = defineJob({
  kind: 'compliance.daily',
  payloadIds: ['organisationId'],
  resourceType: 'organisation',
  resourceKey: 'organisationId',
  maxAttempts: 3,
});

/** 00:15 UTC is 06:00 in Nepal: tasks are there when the office opens. */
const DAILY_RUN_UTC_HOUR = 0;
const DAILY_RUN_UTC_MINUTE = 15;
/** More licences than one organisation will hold; a bound on the query, not a rule. */
const MAX_LICENCES_PER_RUN = 1_000;

/**
 * The next daily run after a moment.
 *
 * @param now - The moment
 * @returns The next 00:15 UTC strictly after it
 */
export function nextDailyRunAt(now: Date): Date {
  const today = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      DAILY_RUN_UTC_HOUR,
      DAILY_RUN_UTC_MINUTE,
    ),
  );
  if (today.getTime() > now.getTime()) return today;
  return new Date(today.getTime() + 86_400_000);
}

function reminderTitle(
  branchName: string,
  expiresOn: string,
  threshold: LicenceReminderThreshold,
): string {
  return threshold === 'on_expiry'
    ? `The licence of ${branchName} expired on ${expiresOn}. Record the renewed licence`
    : `Renew the licence of ${branchName} before it expires on ${expiresOn}`;
}

interface DueReminder {
  licenceId: string;
  branchId: string;
  branchName: string;
  expiresOn: string;
  threshold: LicenceReminderThreshold;
}

export interface ComplianceReminderNotification {
  orgId: string;
  assigneeMemberId: string;
  reminder: DueReminder;
}

export interface ComplianceNotificationDependencies {
  onReminder?: (notification: ComplianceReminderNotification) => Promise<void>;
}

const reminderKey = (licenceId: string, threshold: string, expiresOn: string) =>
  `${licenceId}:${threshold}:${expiresOn}`;

/** The reminders due today that were not created before. Reads only. */
async function dueReminders(context: DailyContext, today: string): Promise<DueReminder[]> {
  const { db } = context;
  const branches = await db.branch.findMany({
    where: OPEN_BRANCH,
    take: MAX_LICENCES_PER_RUN,
    select: { id: true, name: true },
  });
  if (branches.length === 0) return [];
  const branchName = new Map(branches.map((branch) => [branch.id, branch.name]));
  const licences = await db.branchLicence.findMany({
    where: { AND: [{ branchId: { in: [...branchName.keys()] } }, unset('replacedAt')] },
    take: MAX_LICENCES_PER_RUN,
    select: { id: true, branchId: true, expiresOn: true },
  });
  const due = licences.flatMap((licence) => {
    const threshold = dueLicenceReminder(licence.expiresOn, today);
    return threshold === null
      ? []
      : [
          {
            licenceId: licence.id,
            branchId: licence.branchId,
            branchName: branchName.get(licence.branchId) ?? '',
            expiresOn: licence.expiresOn,
            threshold,
          },
        ];
  });
  if (due.length === 0) return [];
  const sent = await db.licenceReminder.findMany({
    where: { licenceId: { in: due.map((reminder) => reminder.licenceId) } },
    select: { licenceId: true, threshold: true, expiresOn: true },
  });
  const sentKeys = new Set(
    sent.map((row) => reminderKey(row.licenceId, row.threshold, row.expiresOn)),
  );
  return due.filter(
    (reminder) =>
      !sentKeys.has(reminderKey(reminder.licenceId, reminder.threshold, reminder.expiresOn)),
  );
}

/** The longest-standing active owner, who receives renewal tasks. */
async function ownerMemberId(db: DailyContext['db']): Promise<string | null> {
  const owner = await db.membership.findFirst({
    where: { role: 'owner', status: 'active' },
    orderBy: { id: 'asc' },
    select: { id: true },
  });
  return owner?.id ?? null;
}

async function createReminder(
  transaction: TenantTransaction,
  context: DailyContext,
  reminder: DueReminder,
  assigneeMemberId: string,
): Promise<void> {
  const orgId = context.job.orgId;
  const task = await transaction.task.create({
    data: {
      orgId,
      title: reminderTitle(reminder.branchName, reminder.expiresOn, reminder.threshold),
      dueAt: new Date(`${reminder.expiresOn}T00:00:00.000Z`),
      assigneeMemberId,
      // Admissions OS created it, not a colleague: shown with no creator.
      createdByMemberId: SYSTEM_ACTOR_ID,
      branchId: reminder.branchId,
    },
    select: { id: true },
  });
  await transaction.licenceReminder.create({
    data: {
      orgId,
      licenceId: reminder.licenceId,
      threshold: reminder.threshold,
      expiresOn: reminder.expiresOn,
      taskId: task.id,
    },
    select: { id: true },
  });
  await recordAudit(transaction, systemAuditActor(orgId, null), context.requestId, {
    action: 'licence.renewal_reminder',
    resourceType: 'branch_licence',
    resourceId: reminder.licenceId,
  });
}

type DailyContext = JobContext<JobPayload<'organisationId'>>;

/**
 * One organisation's daily compliance run: creates due renewal tasks, then
 * queues tomorrow's run in the same transaction as its own end.
 *
 * @param context - The job
 */
export async function runComplianceDaily(
  context: DailyContext,
  notifications: ComplianceNotificationDependencies = {},
): Promise<void> {
  const now = context.now();
  const today = utcDateOf(now);
  const due = await dueReminders(context, today);
  const assignee = due.length > 0 ? await ownerMemberId(context.db) : null;
  if (due.length > 0 && assignee === null) {
    // Every organisation has an owner; one without leaves nobody to remind.
    context.logger.warn(
      { orgId: context.job.orgId, code: 'no_active_owner', due: due.length },
      'licence reminders skipped',
    );
  }
  await context.db.$transaction(async (transaction) => {
    await context.holdLeaseIn(transaction);
    if (assignee !== null) {
      for (const reminder of due) await createReminder(transaction, context, reminder, assignee);
    }
    // Ended first, so this run no longer counts as pending when the next is queued.
    await context.completeIn(transaction);
    await ensureJobQueued(
      transaction,
      { orgId: context.job.orgId, userId: null, requestId: context.requestId },
      COMPLIANCE_DAILY_JOB,
      { organisationId: context.job.orgId },
      nextDailyRunAt(now),
    );
  });
  if (assignee !== null && notifications.onReminder) {
    for (const reminder of due) {
      try {
        await notifications.onReminder({
          orgId: context.job.orgId,
          assigneeMemberId: assignee,
          reminder,
        });
      } catch {
        context.logger.warn({ jobId: context.job.id }, 'compliance reminder email failed');
      }
    }
  }
}

/** The daily run, as the runner keeps it scheduled for every active organisation. */
export const complianceRecurringJobs: readonly RecurringJob[] = [
  {
    definition: COMPLIANCE_DAILY_JOB,
    payloadFor: (orgId) => ({ organisationId: orgId }),
    // A new organisation, or one whose run failed, runs at once rather than waiting a day.
    firstRunAt: (now) => now,
  },
];

/**
 * Every job of the compliance area.
 *
 * @param deps - Storage, scanner and logger for the file check
 * @returns The jobs, for the runner's registry
 */
export function complianceJobs(
  deps: ComplianceCheckDependencies & ComplianceNotificationDependencies,
): RegisteredJob[] {
  return [
    handleJob(COMPLIANCE_DOCUMENT_CHECK_JOB, (context) =>
      runComplianceDocumentCheck(context, deps),
    ),
    handleJob(COMPLIANCE_DAILY_JOB, (context) => runComplianceDaily(context, deps)),
  ];
}
