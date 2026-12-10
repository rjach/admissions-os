import { ORGANISATION_SUSPENDED_MESSAGE, SUPPORT_READ_ONLY_MESSAGE } from '@aos/shared';
import { ApiError } from './api-client';

/*
  Two refusals can answer almost any change in the app: the organisation is
  suspended, or the person is Admissions OS support in a read-only session.
  Neither is about the form the person filled in, so they are said the same
  way everywhere, in the API's own safe words from @aos/shared. The screen
  switches on the code; it never reads the message the server sent.
*/

export type RestrictionCode = 'organisation_suspended' | 'support_read_only';

const RESTRICTION_MESSAGES: Record<RestrictionCode, string> = {
  organisation_suspended: ORGANISATION_SUSPENDED_MESSAGE,
  support_read_only: SUPPORT_READ_ONLY_MESSAGE,
};

/** @returns the restriction's code when the error is one of the two, otherwise null */
export function restrictionOf(error: unknown): RestrictionCode | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === 'organisation_suspended' || error.code === 'support_read_only') {
    return error.code;
  }
  return null;
}

/** The safe sentence for one restriction. */
export function restrictionSentence(code: RestrictionCode): string {
  return RESTRICTION_MESSAGES[code];
}

/**
 * The sentence to show for a refusal by suspension or by a support session.
 *
 * @param error - Anything a request threw
 * @returns The safe sentence, or null when the error is something else
 */
export function restrictionMessage(error: unknown): string | null {
  const code = restrictionOf(error);
  return code ? RESTRICTION_MESSAGES[code] : null;
}

/**
 * The sentence for a failed change: the restriction's own sentence when the
 * change was refused by a suspension or a support session, otherwise the
 * screen's own sentence. Every failure message in the app starts here, so a
 * form never tells a suspended organisation to check its connection.
 *
 * @param error - Anything a request threw
 * @param fallback - The screen's whole sentence for any other failure
 * @returns The sentence to show
 */
export function failureSentence(error: unknown, fallback: string): string {
  return restrictionMessage(error) ?? fallback;
}
