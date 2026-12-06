import { type AiEnv } from '../../config/env';
import { type Database } from '../../platform/db/database';
import { aiConfigFromEnv, aiProviderFromEnv } from './config';
import { type AiGatewayDeps } from './gateway';
import { PURPOSE_FEATURE_FLAGS } from './purpose-flags';
import { AI_PURPOSES } from './purposes';
import { createAiRunStore } from './run-store';

export interface AiGatewaySetup {
  /** The database. Runs and budgets are written through its tenant client, outside any transaction. */
  database: Pick<Database, 'tenant'>;
  env: AiEnv;
  fetch: typeof fetch;
  /**
   * Whether a feature flag is on for the organisation under the global-and-tenant
   * rule (`isOnGloballyAndForTenant` in platform/flags). The gateway refuses a
   * purpose whose flag is not on, before any other check.
   */
  isFeatureOn: (flagKey: string, orgId: string) => Promise<boolean>;
  /** Whether a student's consent to AI processing and to sending data abroad is recorded. */
  hasAiConsent: AiGatewayDeps['hasAiConsent'];
  now?: () => Date;
}

/**
 * Builds the gateway's dependencies once, at start-up. The only way
 * application code gets them, so the production registry, the configured
 * provider and the database-backed budget cannot be swapped by a caller.
 *
 * @param setup - Database, AI settings, fetch, kill switch and consent check
 * @returns The dependencies to pass to runAi
 * @throws Error when a configured model has no price
 */
export function createAiGatewayDeps(setup: AiGatewaySetup): AiGatewayDeps {
  return {
    registry: AI_PURPOSES,
    config: aiConfigFromEnv(setup.env),
    provider: aiProviderFromEnv(setup.env, setup.fetch),
    runs: createAiRunStore(setup.database),
    isKillSwitchOn: killSwitchFromFlags(setup.isFeatureOn),
    hasAiConsent: setup.hasAiConsent,
    now: setup.now ?? (() => new Date()),
  };
}

/**
 * The gateway's kill switch, read from feature flags: on (refuse) unless the
 * purpose's flag is on for everyone and for the organisation. A purpose with
 * no flag is always refused.
 *
 * @param isFeatureOn - Reads one flag for one organisation
 * @returns The kill switch the gateway asks before every call
 */
export function killSwitchFromFlags(
  isFeatureOn: AiGatewaySetup['isFeatureOn'],
): AiGatewayDeps['isKillSwitchOn'] {
  return async (purposeId, orgId) => {
    const flagKey = PURPOSE_FEATURE_FLAGS.get(purposeId);
    if (flagKey === undefined) return true;
    return !(await isFeatureOn(flagKey, orgId));
  };
}
