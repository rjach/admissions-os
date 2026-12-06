import { type Database } from '../../platform/db/database';
import { COST_CURRENCY } from './pricing';

export const AI_RUN_OUTCOMES = [
  'ok',
  'purpose_unregistered',
  'disabled',
  'unavailable',
  'budget_exhausted',
  'consent_missing',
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

/** Where AI runs and budgets are kept. Every call runs inside the current organisation's context. */
export interface AiRunStore {
  /**
   * Adds an amount to the organisation's spend for a month if the total stays
   * within the cap. Safe under concurrent calls.
   *
   * @returns Whether the amount was reserved
   */
  reserve(
    orgId: string,
    period: string,
    amountMinorUnits: number,
    capMinorUnits: number,
  ): Promise<boolean>;
  /** Corrects a month's spend once a call's actual cost is known. Negative releases a reservation. */
  settle(orgId: string, period: string, deltaMinorUnits: number): Promise<void>;
  /** @returns The ID of the run record, which saved results refer to */
  record(orgId: string, run: AiRunRecord): Promise<string>;
  /** The month's spend so far, with reservations held, in US cents. Zero for a month not started. */
  committedSpend(orgId: string, period: string): Promise<number>;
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

  const addToPeriod = (orgId: string, period: string, amount: number) =>
    db.aiBudgetPeriod.upsert({
      where: { orgId_period: { orgId, period } },
      create: { orgId, period, committedMinorUnits: amount },
      update: { committedMinorUnits: { increment: amount } },
      select: { committedMinorUnits: true },
    });

  // The first two calls of a month can both try to create the period; the loser
  // fails on the unique index, and its retry finds the row and increments it.
  const addWithRetry = async (orgId: string, period: string, amount: number) => {
    try {
      return await addToPeriod(orgId, period, amount);
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      return addToPeriod(orgId, period, amount);
    }
  };

  return {
    // Increment first, then check: the increment is atomic, so every call that sees a
    // total within the cap was counted together with every reservation still held.
    // Prisma's conditional updates on MongoDB read and write in two steps, so a
    // "where under the cap" update would not be atomic.
    async reserve(orgId, period, amount, cap) {
      const after = await addWithRetry(orgId, period, amount);
      if (after.committedMinorUnits <= cap) return true;
      await addWithRetry(orgId, period, -amount);
      return false;
    },
    async settle(orgId, period, delta) {
      if (delta === 0) return;
      await addWithRetry(orgId, period, delta);
    },
    async record(orgId, run) {
      const created = await db.aiRun.create({
        data: { orgId, ...run, costCurrency: COST_CURRENCY },
        select: { id: true },
      });
      return created.id;
    },
    async committedSpend(orgId, period) {
      const row = await db.aiBudgetPeriod.findUnique({
        where: { orgId_period: { orgId, period } },
        select: { committedMinorUnits: true },
      });
      return row?.committedMinorUnits ?? 0;
    },
  };
}

// Prisma's code for a unique constraint violation. Read structurally: only platform/db
// may import the Prisma client's error classes.
const UNIQUE_CONFLICT_CODE = 'P2002';

function isUniqueConflict(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === UNIQUE_CONFLICT_CODE
  );
}

const OBJECT_ID_HEX_LENGTH = 24;

/** An ObjectId-shaped ID for the nth run kept in memory. */
function inMemoryRunId(position: number): string {
  return position.toString(16).padStart(OBJECT_ID_HEX_LENGTH, '0');
}

/** An AI run store in memory, for evaluation runs and tests. */
export interface InMemoryAiRunStore extends AiRunStore {
  readonly runs: readonly (AiRunRecord & { orgId: string })[];
  committed(orgId: string, period: string): number;
}

/**
 * A store that keeps runs and budgets in memory.
 *
 * @param priorSpendMinorUnits - Spend already in any month when it is first touched, in US cents
 * @returns The store, with the runs it recorded
 */
export function createInMemoryAiRunStore(priorSpendMinorUnits = 0): InMemoryAiRunStore {
  const runs: (AiRunRecord & { orgId: string })[] = [];
  const periods = new Map<string, number>();
  const committed = (orgId: string, period: string) =>
    periods.get(`${orgId}/${period}`) ?? priorSpendMinorUnits;
  const add = (orgId: string, period: string, amount: number) => {
    periods.set(`${orgId}/${period}`, committed(orgId, period) + amount);
  };
  return {
    runs,
    committed,
    reserve: (orgId, period, amount, cap) => {
      if (committed(orgId, period) + amount > cap) return Promise.resolve(false);
      add(orgId, period, amount);
      return Promise.resolve(true);
    },
    settle: (orgId, period, delta) => {
      add(orgId, period, delta);
      return Promise.resolve();
    },
    record: (orgId, run) => {
      runs.push({ orgId, ...run });
      return Promise.resolve(inMemoryRunId(runs.length));
    },
    committedSpend: (orgId, period) => Promise.resolve(committed(orgId, period)),
  };
}
