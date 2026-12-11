import { recordAudit, recordAuditEvents, systemAuditActor } from '../../platform/audit/audit';
import type { TenantTransaction } from '../../platform/db/database';
import {
  handleJob,
  isFinalJobFailure,
  JobError,
  type JobContext,
  type JobPayload,
  type RegisteredJob,
} from '../../platform/jobs';
import { WHATSAPP_CONNECT_JOB } from './messaging-job-kinds';
import {
  WhatsAppGatewayError,
  type WhatsAppGatewayFailure,
  type WhatsAppNumber,
} from './whatsapp-gateway';
import { webhookCallbackUrl, type WhatsAppSetup } from './whatsapp-setup';
import { openConnectCode, sealAccessToken } from './whatsapp-token';

/**
 * `whatsapp.connect`: exchanges Meta's code for the business's token, lists the
 * numbers it can see, subscribes our app to each WABA with this organisation's
 * callback URL, then stores the numbers with the sealed token, in one
 * transaction with the job's end. Meta is called outside any transaction.
 *
 * Meta's code works once, so only a failure to reach Meta before the exchange
 * is retried. Anything after a successful exchange that fails ends the attempt
 * as failed; the owner presses Connect again.
 */

type ConnectContext = JobContext<JobPayload<'attemptId'>>;
type ConnectFailure = WhatsAppGatewayFailure | 'no_numbers';

interface Attempt {
  id: string;
  status: string;
  codeSealed: string | null;
  branchId: string;
  startedByMemberId: string;
  userId: string;
}

interface Connected {
  numbers: WhatsAppNumber[];
  accessToken: string;
}

async function loadAttempt(context: ConnectContext): Promise<Attempt> {
  const attempt = await context.db.whatsAppConnectAttempt.findUnique({
    where: { id: context.payload.attemptId },
    select: {
      id: true,
      status: true,
      codeSealed: true,
      branchId: true,
      startedByMemberId: true,
      userId: true,
    },
  });
  if (!attempt) throw new JobError('attempt_missing', false);
  return attempt;
}

/** Talks to Meta. Returns the numbers, or the failure that ends the attempt. */
async function connectAtMeta(
  context: ConnectContext,
  setup: Exclude<WhatsAppSetup, { mode: 'off' }>,
  code: string,
): Promise<Connected | ConnectFailure> {
  const { gateway } = setup;
  let accessToken: string;
  try {
    ({ accessToken } = await gateway.exchangeCode({ code, redirectUri: setup.redirectUri }));
  } catch (error) {
    if (!(error instanceof WhatsAppGatewayError)) throw error;
    if (error.failure !== 'meta_unreachable') return error.failure;
    // The code is still unused when Meta could not be reached: another try may work.
    // On the last attempt the runner would not retry, so the attempt ends as failed here.
    const retry = new JobError('meta_unreachable', true);
    if (!isFinalJobFailure(retry, context.job)) throw retry;
    return error.failure;
  }
  try {
    const numbers = await gateway.listNumbers(accessToken);
    if (numbers.length === 0) return 'no_numbers';
    const callbackUrl = webhookCallbackUrl(setup.callbackOrigin, context.job.orgId);
    // One call per WABA, usually one.
    for (const wabaId of new Set(numbers.map((number) => number.wabaId))) {
      await gateway.subscribeApp({
        accessToken,
        wabaId,
        callbackUrl,
        verifyToken: setup.verifyToken,
      });
    }
    return { numbers, accessToken };
  } catch (error) {
    if (error instanceof WhatsAppGatewayError) return error.failure;
    throw error;
  }
}

async function storeNumbers(
  transaction: TenantTransaction,
  context: ConnectContext,
  setup: Exclude<WhatsAppSetup, { mode: 'off' }>,
  attempt: Attempt,
  connected: Connected,
): Promise<string[]> {
  const orgId = context.job.orgId;
  const now = context.now();
  const tokenSealed = sealAccessToken(setup.tokenKey, connected.accessToken, orgId);
  const ids: string[] = [];
  // One upsert per number the token can see, usually one: reconnecting a number updates it.
  for (const number of connected.numbers) {
    const fields = {
      branchId: attempt.branchId,
      wabaId: number.wabaId,
      displayNumber: number.displayNumber,
      verifiedName: number.verifiedName,
      tokenSealed,
      status: 'connected' as const,
      connectedByMemberId: attempt.startedByMemberId,
      connectedAt: now,
    };
    const account = await transaction.channelAccount.upsert({
      where: { orgId_phoneNumberId: { orgId, phoneNumberId: number.phoneNumberId } },
      create: { orgId, phoneNumberId: number.phoneNumberId, ...fields },
      update: {
        ...fields,
        disconnectedAt: { unset: true },
        disconnectedByMemberId: { unset: true },
      },
      select: { id: true },
    });
    ids.push(account.id);
  }
  return ids;
}

async function finish(
  context: ConnectContext,
  setup: Exclude<WhatsAppSetup, { mode: 'off' }>,
  attempt: Attempt,
  outcome: Connected | ConnectFailure,
): Promise<void> {
  const orgId = context.job.orgId;
  const auditActor = systemAuditActor(orgId, attempt.userId);
  await context.db.$transaction(async (transaction) => {
    if (typeof outcome === 'string') {
      await transaction.whatsAppConnectAttempt.update({
        where: { id: attempt.id },
        data: { status: 'failed', errorCode: outcome, codeSealed: { unset: true } },
        select: { id: true },
      });
      await recordAudit(transaction, auditActor, context.requestId, {
        action: 'whatsapp.connect_failed',
        resourceType: 'whatsapp_connect_attempt',
        resourceId: attempt.id,
      });
    } else {
      const ids = await storeNumbers(transaction, context, setup, attempt, outcome);
      await transaction.whatsAppConnectAttempt.update({
        where: { id: attempt.id },
        data: { status: 'connected', connectedCount: ids.length, codeSealed: { unset: true } },
        select: { id: true },
      });
      await recordAuditEvents(
        transaction,
        auditActor,
        context.requestId,
        ids.map((id) => ({
          action: 'whatsapp.connect',
          resourceType: 'channel_account',
          resourceId: id,
        })),
      );
    }
    await context.completeIn(transaction);
  });
  context.logger.info(
    {
      jobId: context.job.id,
      orgId,
      attemptId: attempt.id,
      code: typeof outcome === 'string' ? outcome : 'connected',
      numbers: typeof outcome === 'string' ? 0 : outcome.numbers.length,
    },
    'whatsapp connect finished',
  );
}

/**
 * @param dependencies - The WhatsApp setup from start-up
 * @returns The job, for server.ts's job list
 */
export function whatsAppConnectJob(dependencies: { setup: WhatsAppSetup }): RegisteredJob {
  return handleJob(WHATSAPP_CONNECT_JOB, async (context) => {
    const { setup } = dependencies;
    const attempt = await loadAttempt(context);
    if (attempt.status !== 'queued' || attempt.codeSealed === null) {
      // Finished by an earlier run.
      await context.db.$transaction((transaction) => context.completeIn(transaction));
      return;
    }
    // WhatsApp was turned off after the code arrived: nothing can be exchanged.
    if (setup.mode === 'off') throw new JobError('whatsapp_off', false, { report: true });
    const code = openConnectCode(setup.tokenKey, attempt.codeSealed, context.job.orgId);
    const outcome = await connectAtMeta(context, setup, code);
    await finish(context, setup, attempt, outcome);
  });
}
