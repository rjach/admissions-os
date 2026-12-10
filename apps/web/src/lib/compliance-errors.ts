import { ApiError } from './api-client';
import { STORAGE_NOT_SET_UP } from './document-errors';
import { restrictionMessage } from './restricted-errors';

/*
  Sentences for refusals in the compliance hub. Screens switch on the error
  code and the issue path and message the API names, never on its text.
*/

function issuesOf(error: ApiError) {
  return error.issues ?? [];
}

function hasIssue(error: ApiError, path: string, message?: string): boolean {
  return issuesOf(error).some(
    (issue) => issue.path === path && (message === undefined || issue.message === message),
  );
}

/** Field paths the API names with a date refusal, and what each means to a person. */
const DATE_SENTENCES: readonly { path: string; sentence: string }[] = [
  { path: 'body.issuedOn', sentence: 'The issue date cannot be after today.' },
  { path: 'body.depositedOn', sentence: 'The deposit date cannot be after today.' },
  { path: 'body.receivedOn', sentence: 'The date received cannot be after today.' },
  { path: 'body.completedOn', sentence: 'The completion date cannot be after today.' },
  { path: 'body.submittedOn', sentence: 'The submission date cannot be after today.' },
  { path: 'body.expiresOn', sentence: 'The expiry date must be after the start date.' },
];

export const PERIOD_INVALID =
  'The period must end on or after its start, and cover at most a year.';

function invalidInputSentence(error: ApiError): string {
  if (hasIssue(error, 'body.resolvedOn', 'Resolved before it was received')) {
    return 'The resolution date cannot be before the complaint was received.';
  }
  if (hasIssue(error, 'body.resolvedOn')) return 'The resolution date cannot be after today.';
  const dated = DATE_SENTENCES.find((entry) => hasIssue(error, entry.path));
  if (dated) return dated.sentence;
  const periodIssue = issuesOf(error).some(
    (issue) =>
      issue.path.endsWith('periodStart') || issue.path.endsWith('periodEnd') || issue.path === '',
  );
  if (periodIssue) return PERIOD_INVALID;
  if (issuesOf(error).some((issue) => issue.path.startsWith('body.income'))) {
    return 'Check the income lines: one line per currency, amounts of zero or more.';
  }
  return 'Check the details and try again.';
}

function conflictSentence(error: ApiError): string {
  if (hasIssue(error, 'retry', 'concurrent_change')) {
    return 'Someone changed this at the same moment. Nothing was saved. Try again.';
  }
  if (hasIssue(error, 'period', 'report_too_large')) {
    return 'The period holds too many records for one report. Choose a shorter period.';
  }
  if (hasIssue(error, 'status')) {
    return 'This complaint has moved on since you opened it. The page has been refreshed.';
  }
  return 'This changed while you were looking. Refresh the page and try again.';
}

/**
 * The sentence for a failed change or export in the compliance hub.
 *
 * @param error - What the mutation threw
 * @param fallback - The whole sentence when nothing more specific applies
 */
export function complianceFailureMessage(error: unknown, fallback: string): string {
  // A suspension or a read-only support session is said in its own words, before anything else.
  const restriction = restrictionMessage(error);
  if (restriction) return restriction;
  if (!(error instanceof ApiError)) return fallback;
  if (error.code === 'forbidden') return 'Your role cannot do this.';
  if (error.code === 'not_found') return 'This is no longer available. Refresh the page.';
  if (error.code === 'storage_not_configured') return STORAGE_NOT_SET_UP;
  if (error.code === 'rate_limited') {
    return 'Too many requests in a short time. Wait a minute and try again.';
  }
  if (error.code === 'invalid_input') return invalidInputSentence(error);
  if (error.code === 'conflict') return conflictSentence(error);
  return fallback;
}
