import { type Database } from '../../platform/db/database';
import { COST_CURRENCY } from './pricing';

export const AI_RUN_OUTCOMES = [
  'ok',
  'purpose_unregistered',
  'disabled',
  'unavailable',
  'budget_exhausted',
  'input_invalid',
  'input_too_large',
  'provider_error',
  'timeout',
  'model_refused',
  'output_invalid',
  'wording_blocked',
] as const;

export type AiRunOutcome = (typeof AI_RUN_OUTCOMES)[number];

/** What the gateway records about one call. Metadata only, never content. */
export interface AiRunRecord {
  purposeId: string;
  promptVersion: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costMinorUnits: number;
  durationMs: number;
  outcome: AiRunOutcome;
}

/** Where AI runs are kept. Every call runs inside the current organisation's context. */
export interface AiRunStore {
  /** Total cost of the organisation's runs since a moment, in US cents. */
  spentSince(since: Date): Promise<number>;
  record(orgId: string, run: AiRunRecord): Promise<void>;
}

/**
 * AI runs in the database, through the tenant client.
 *
 * Takes the database, not a handler's transaction, on purpose: a model call
 * costs money whether or not the request around it commits, so its record
 * must survive a rollback. Each write commits on its own.
 *
 * @param database - The database; its tenant client is used, never a transaction
 * @returns A store limited to the organisation in the request context
 */
export function createAiRunStore(database: Pick<Database, 'tenant'>): AiRunStore {
  const db = database.tenant;
  return {
    async spentSince(since) {
      const total = await db.aiRun.aggregate({
        where: { createdAt: { gte: since } },
        _sum: { costMinorUnits: true },
      });
      return total._sum.costMinorUnits ?? 0;
    },
    async record(orgId, run) {
      await db.aiRun.create({
        data: { orgId, ...run, costCurrency: COST_CURRENCY },
        select: { id: true },
      });
    },
  };
}

/** An AI run store in memory, for evaluation runs and tests. */
export interface InMemoryAiRunStore extends AiRunStore {
  readonly runs: readonly (AiRunRecord & { orgId: string })[];
}

/**
 * A store that keeps runs in memory and reports a fixed prior spend.
 *
 * @param priorSpendMinorUnits - Spend this month before the first run, in US cents
 * @returns The store, with the runs it recorded
 */
export function createInMemoryAiRunStore(priorSpendMinorUnits = 0): InMemoryAiRunStore {
  const runs: (AiRunRecord & { orgId: string })[] = [];
  return {
    runs,
    spentSince: () =>
      Promise.resolve(
        runs.reduce((total, run) => total + run.costMinorUnits, priorSpendMinorUnits),
      ),
    record: (orgId, run) => {
      runs.push({ orgId, ...run });
      return Promise.resolve();
    },
  };
}
