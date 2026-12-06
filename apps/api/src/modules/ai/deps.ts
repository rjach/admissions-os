import { type AiEnv } from '../../config/env';
import { type Database } from '../../platform/db/database';
import { aiConfigFromEnv, aiProviderFromEnv } from './config';
import { type AiGatewayDeps } from './gateway';
import { AI_PURPOSES } from './purposes';
import { createAiRunStore } from './run-store';

export interface AiGatewaySetup {
  /** The database. Runs and budgets are written through its tenant client, outside any transaction. */
  database: Pick<Database, 'tenant'>;
  env: AiEnv;
  fetch: typeof fetch;
  /** The per-feature, per-tenant kill switch, from feature flags once they exist. */
  isKillSwitchOn: (purposeId: string, orgId: string) => Promise<boolean>;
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
    isKillSwitchOn: setup.isKillSwitchOn,
    hasAiConsent: setup.hasAiConsent,
    now: setup.now ?? (() => new Date()),
  };
}
