import { recordAudit, systemAuditActor } from '../../platform/audit/audit';
import type { DirectoryDb } from '../../platform/db/database';
import { handleJob, JobError, type RegisteredJob } from '../../platform/jobs';
import { planInForce } from '../admin-billing';
import type { PlanLookup } from './billing.service';
import { BILLING_DODO_CHECKOUT_JOB } from './billing-job-kinds';
import { DodoGatewayError } from './dodo-gateway';
import type { DodoSetup } from './dodo-setup';

/**
 * `billing.dodo_checkout`: creates the organisation's Dodo customer the first
 * time (its name and the requesting owner's email, with our organisation ID in
 * the metadata), then a hosted checkout for the plan in force, one unit per
 * open branch. The customer ID is stored at once, in its own short
 * transaction, so a later failure never creates a second customer.
 */

const OPEN_BRANCH = { OR: [{ closedAt: { isSet: false } }, { closedAt: null }] };

function asJobError(error: unknown): unknown {
  if (!(error instanceof DodoGatewayError)) return error;
  const retry = error.failure === 'dodo_unreachable';
  return new JobError(error.failure, retry, { report: !retry });
}

export interface DodoCheckoutJobDependencies {
  setup: DodoSetup;
  findPlan: PlanLookup;
  /** The organisation's name and the owner's email, for the Dodo customer. */
  directory: DirectoryDb;
}

/** @returns The job, for server.ts's job list */
export function billingDodoCheckoutJob(dependencies: DodoCheckoutJobDependencies): RegisteredJob {
  const { setup, findPlan, directory } = dependencies;
  return handleJob(BILLING_DODO_CHECKOUT_JOB, async (context) => {
    if (setup.mode === 'off') throw new JobError('dodo_unavailable', false);
    const { db, job, payload } = context;
    const subscription = await db.subscription.findUnique({
      where: { id: payload.subscriptionId },
      select: {
        id: true,
        billingRail: true,
        planCode: true,
        pendingPlanCode: true,
        nextBillingDate: true,
        dodoCustomerId: true,
      },
    });
    if (!subscription) throw new JobError('subscription_missing', false);
    if (subscription.billingRail !== 'dodo') throw new JobError('not_dodo_rail', false);
    const plan = await findPlan(planInForce(subscription, context.now()));
    if (!plan?.dodoProductId) throw new JobError('plan_not_on_dodo', false, { report: true });
    const productId = plan.dodoProductId;
    const quantity = await db.branch.count({ where: OPEN_BRANCH });
    if (quantity === 0) throw new JobError('no_open_branch', false);

    try {
      let customerId = subscription.dodoCustomerId;
      if (customerId === null) {
        const requester = context.enqueuedByUserId;
        if (!requester) throw new JobError('requester_missing', false);
        const [organisation, user] = await Promise.all([
          directory.organisation.findUnique({ where: { id: job.orgId }, select: { name: true } }),
          directory.user.findUnique({ where: { id: requester }, select: { email: true } }),
        ]);
        if (!organisation || !user) throw new JobError('contact_missing', false);
        const created = await setup.gateway.createCustomer({
          name: organisation.name,
          email: user.email,
          organisationId: job.orgId,
        });
        customerId = created.customerId;
        const newCustomerId = customerId;
        await db.$transaction(async (transaction) => {
          await context.holdLeaseIn(transaction);
          await transaction.subscription.update({
            where: { id: subscription.id },
            data: { dodoCustomerId: newCustomerId },
            select: { id: true },
          });
        });
      }
      const checkout = await setup.gateway.createCheckout({
        customerId,
        productId,
        quantity,
        returnUrl: setup.returnUrl,
        organisationId: job.orgId,
      });
      await db.$transaction(async (transaction) => {
        await transaction.subscription.update({
          where: { id: subscription.id },
          data: { dodoCheckoutUrl: checkout.checkoutUrl, dodoCheckoutCreatedAt: context.now() },
          select: { id: true },
        });
        await recordAudit(
          transaction,
          systemAuditActor(job.orgId, context.enqueuedByUserId),
          context.requestId,
          {
            action: 'billing.checkout_ready',
            resourceType: 'subscription',
            resourceId: subscription.id,
          },
        );
        await context.completeIn(transaction);
      });
    } catch (error) {
      throw asJobError(error);
    }
    context.logger.info({ jobId: job.id, orgId: job.orgId }, 'dodo checkout ready');
  });
}
