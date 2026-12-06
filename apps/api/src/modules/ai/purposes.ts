import { DOCUMENT_CONSISTENCY, DOCUMENT_EXTRACT } from './document-purposes';
import { createPurposeRegistry } from './purpose';

/**
 * Every purpose the gateway accepts in production. Each arrives with its
 * evaluation set (evals/sets) and review. Evaluation-only purposes live in
 * evals/eval-purposes.ts.
 */
export const AI_PURPOSES = createPurposeRegistry([DOCUMENT_EXTRACT, DOCUMENT_CONSISTENCY]);
