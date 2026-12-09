import type { RegisteredJob } from '../../platform/jobs';
import { billingDodoCheckoutJob, type DodoCheckoutJobDependencies } from './dodo-checkout-job';
import { billingDodoEventJob } from './dodo-event-job';

/**
 * The billing module's jobs, for server.ts's runner.
 *
 * @param dependencies - Dodo, the plan lookup and the directory, for checkout
 */
export function billingJobs(dependencies: DodoCheckoutJobDependencies): RegisteredJob[] {
  return [billingDodoEventJob(), billingDodoCheckoutJob(dependencies)];
}
