import { PROVIDER_GATES, type ProviderGate } from '@aos/shared';
import { ApiError } from './api-client';
import { refusedGates } from './document-errors';
import { refusedForNoc } from './visa-errors';
import { restrictionMessage } from './restricted-errors';

/*
  Reads refusals in the providers and applications area. Screens switch on
  the error code and the issue path, never on the server's message text.
*/

const PROVIDER_GATE_PATH = 'provider_gate';
const STUDENT_STAGE_PATH = 'student_stage';

function conflictIssues(error: unknown) {
  if (!(error instanceof ApiError) || error.code !== 'conflict') return [];
  return error.issues ?? [];
}

/** @returns the provider gates a refusal names; empty when it named none */
export function refusedProviderGates(error: unknown): ProviderGate[] {
  return conflictIssues(error)
    .filter((issue) => issue.path === PROVIDER_GATE_PATH)
    .map((issue) => PROVIDER_GATES.find((gate) => gate === issue.message))
    .filter((gate): gate is ProviderGate => gate !== undefined);
}

/** @returns true when the student was at a stage that takes no new applications */
export function refusedForStudentStage(error: unknown): boolean {
  return conflictIssues(error).some((issue) => issue.path === STUDENT_STAGE_PATH);
}

/** @returns true when the refusal names a gate, so it can be explained step by step */
export function isGateRefusal(error: unknown): boolean {
  return (
    refusedProviderGates(error).length > 0 ||
    refusedForStudentStage(error) ||
    refusedForNoc(error) ||
    refusedGates(error).length > 0
  );
}

/**
 * The sentence for a failed change in this area that is not a gate refusal.
 *
 * @param error - What the mutation threw
 * @param fallback - The whole sentence when nothing more specific applies
 */
export function applicationFailureMessage(error: unknown, fallback: string): string {
  // A suspension or a read-only support session is said in its own words, before anything else.
  const restriction = restrictionMessage(error);
  if (restriction) return restriction;
  if (!(error instanceof ApiError)) return fallback;
  if (error.code === 'forbidden') return 'Your role cannot do this.';
  if (error.code === 'not_found') return 'This is no longer available. Refresh the page.';
  if (error.code === 'conflict') {
    return 'Someone changed this while you were looking. It has been refreshed; try again.';
  }
  if (error.code === 'invalid_input') return 'Check the details and try again.';
  return fallback;
}

/**
 * The field a refused input names, such as `body.portalUrl` as `portalUrl`.
 *
 * @returns field name to the server's issue, for fields this form shows
 */
export function fieldIssues(error: unknown): Record<string, true> {
  if (!(error instanceof ApiError) || error.code !== 'invalid_input') return {};
  const fields: Record<string, true> = {};
  for (const issue of error.issues ?? []) {
    const field = issue.path.replace(/^body\./, '');
    if (field) fields[field] = true;
  }
  return fields;
}
