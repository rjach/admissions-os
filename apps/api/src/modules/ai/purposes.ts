import { createPurposeRegistry } from './purpose';

/**
 * Every purpose the gateway accepts in production. Empty until the first AI
 * feature is approved: each purpose arrives with its evaluation set and review.
 * Evaluation-only purposes live in evals/eval-purposes.ts.
 */
export const AI_PURPOSES = createPurposeRegistry([]);
