import {
  ConsentChangeResultSchema,
  DataRequestDecisionResultSchema,
  PortalAccountChangeResultSchema,
  PortalInviteResultSchema,
  PortalMessageChangeResultSchema,
  RevealedVisaHistorySchema,
  type GiveConsentBody,
} from '@aos/shared';
import { apiRequest } from './api-client';
import { segment } from './query-string';

/*
  Changes on the staff side of the student portal. Each is audited by the
  API. POSTs that take no input send {} because the API refuses an empty JSON
  body.
*/

const NO_INPUT = {};

/**
 * Invites the student to the portal, or sends the invite again. The link in
 * the answer holds a secret: it is shown once and never stored in the browser.
 */
export function inviteToPortal(studentId: string) {
  return apiRequest(`/students/${segment(studentId)}/portal-invite`, PortalInviteResultSchema, {
    method: 'POST',
    body: NO_INPUT,
  });
}

/** Stops the student signing in. Their open portal sessions end at once. */
export function disablePortalAccess(studentId: string) {
  return apiRequest(
    `/students/${segment(studentId)}/portal/disable`,
    PortalAccountChangeResultSchema,
    { method: 'POST', body: NO_INPUT },
  );
}

/** Records a consent the student or a guardian gave on paper. */
export function recordPaperConsent(studentId: string, body: GiveConsentBody) {
  return apiRequest(`/students/${segment(studentId)}/consents`, ConsentChangeResultSchema, {
    method: 'POST',
    body,
  });
}

/**
 * Reads the student's visa history in clear. Each call is audited and shows
 * on the timeline. The answer is never cached: it lives only in the mutation.
 */
export function revealVisaHistory(studentId: string) {
  return apiRequest(
    `/students/${segment(studentId)}/profile/reveal-visa-history`,
    RevealedVisaHistorySchema,
    { method: 'POST', body: NO_INPUT },
  );
}

export function replyToStudent(studentId: string, body: string) {
  return apiRequest(`/students/${segment(studentId)}/messages`, PortalMessageChangeResultSchema, {
    method: 'POST',
    body: { body },
  });
}

/** Records the owner's decision. Nothing is corrected or deleted by it. */
export function decideDataRequest(
  dataRequestId: string,
  decision: { status: 'done' | 'declined'; note: string },
) {
  return apiRequest(
    `/data-requests/${segment(dataRequestId)}/decide`,
    DataRequestDecisionResultSchema,
    { method: 'POST', body: decision },
  );
}
