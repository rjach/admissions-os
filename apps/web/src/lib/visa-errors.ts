import { NOC_BEFORE_PAYMENT_RULE, VISA_LODGE_GATES, type VisaLodgeGate } from '@aos/shared';
import { ApiError } from './api-client';
import { restrictionMessage } from './restricted-errors';

/*
  Reads refusals in the NOC and visa area. Screens switch on the error code
  and the issue path, never on the server's message text.
*/

const VISA_GATE_PATH = 'visa_gate';
const NOC_GATE_PATH = 'noc_gate';

function issuesOf(error: unknown, code: ApiError['code']) {
  if (!(error instanceof ApiError) || error.code !== code) return [];
  return error.issues ?? [];
}

function hasIssue(error: unknown, code: ApiError['code'], path: string, message?: string) {
  return issuesOf(error, code).some(
    (issue) => issue.path === path && (message === undefined || issue.message === message),
  );
}

/** @returns the ready-to-lodge gates a refusal names; empty when it named none */
export function refusedLodgeGates(error: unknown): VisaLodgeGate[] {
  return issuesOf(error, 'conflict')
    .filter((issue) => issue.path === VISA_GATE_PATH)
    .map((issue) => VISA_LODGE_GATES.find((gate) => gate === issue.message))
    .filter((gate): gate is VisaLodgeGate => gate !== undefined);
}

/** @returns true when a stage move was refused because no issued NOC is recorded */
export function refusedForNoc(error: unknown): boolean {
  return hasIssue(error, 'conflict', NOC_GATE_PATH);
}

/** The rule the NOC gate enforces, cited beside the refusal. */
export const NOC_RULE_CODE = NOC_BEFORE_PAYMENT_RULE;

const CHECK_DETAILS = 'Check the details and try again. Dates cannot be after today.';

/**
 * The sentence for a failed NOC save.
 *
 * @param error - What the mutation threw
 */
export function nocFailureMessage(error: unknown): string {
  if (hasIssue(error, 'conflict', 'noc', 'noc_relied_on')) {
    return 'The deposit was recorded against this issued NOC, so it cannot go back to applied. You can still correct its dates and number.';
  }
  return visaFailureMessage(error, 'Could not record the NOC. Try again.');
}

/**
 * The sentence for a failed change in the visa area that is not a gate refusal.
 *
 * @param error - What the mutation threw
 * @param fallback - The whole sentence when nothing more specific applies
 */
export function visaFailureMessage(error: unknown, fallback: string): string {
  // A suspension or a read-only support session is said in its own words, before anything else.
  const restriction = restrictionMessage(error);
  if (restriction) return restriction;
  if (!(error instanceof ApiError)) return fallback;
  if (error.code === 'forbidden') return 'Your role cannot do this.';
  if (error.code === 'not_found') return 'This is no longer available. Refresh the page.';
  if (error.code === 'invalid_input') {
    if (hasIssue(error, 'invalid_input', 'body.lodgement')) {
      return 'Record the lodgement date and reference from ImmiAccount.';
    }
    return CHECK_DETAILS;
  }
  if (error.code === 'conflict') return conflictMessage(error);
  return fallback;
}

function conflictMessage(error: ApiError): string {
  if (hasIssue(error, 'conflict', 'visa_case', 'open_case_exists')) {
    return 'This student already has an open visa case. It must be granted, refused or withdrawn before another opens.';
  }
  if (hasIssue(error, 'conflict', 'application_stage')) {
    return 'A visa case opens only from an application at CoE issued.';
  }
  if (issuesOf(error, 'conflict').some((issue) => issue.message === 'signed_off')) {
    return 'The file was signed off with this record, so it can be corrected but not cleared. Move the case back to a preparation stage first.';
  }
  if (hasIssue(error, 'conflict', 'pack_figure')) {
    return 'The country pack has no single amount for a living cost, so the worksheet cannot be worked out. The pack must be corrected first; tell the owner.';
  }
  if (hasIssue(error, 'conflict', 'visa_stage')) {
    return 'This cannot change at the case’s current stage. The case has been refreshed.';
  }
  return 'Someone changed this while you were looking. It has been refreshed; try again.';
}

/**
 * The sentence for a failed funds worksheet save.
 *
 * @param error - What the mutation threw
 */
export function fundsFailureMessage(error: unknown): string {
  if (hasIssue(error, 'conflict', 'visa_stage')) {
    return 'The worksheet can change only while the file is being prepared or further information is requested. A signed-off or lodged file keeps its worksheet.';
  }
  if (error instanceof ApiError && error.code === 'not_found') {
    return 'An evidence document is no longer an approved document of this student. Choose the documents again.';
  }
  return visaFailureMessage(error, 'Could not save the worksheet. Try again.');
}
