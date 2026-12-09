import type { GlobalDb } from '../../platform/db/database';
import type { PlanLookup } from './billing.service';

/**
 * Plans are global (no organisation), so the tenant client cannot read them.
 * routes.ts and server.ts build this lookup from the global client and hand
 * the module the function, never the client, as for feature flags.
 *
 * @param global - The global client; only `plan` is used
 * @returns A lookup of one plan by code, with the fields the billing page shows
 */
export function createPlanLookup(global: Pick<GlobalDb, 'plan'>): PlanLookup {
  return (code) =>
    global.plan.findUnique({
      where: { code },
      select: {
        code: true,
        name: true,
        priceMinorUnits: true,
        currency: true,
        interval: true,
        includedSeats: true,
        includedFilesPerMonth: true,
        dodoProductId: true,
      },
    });
}
