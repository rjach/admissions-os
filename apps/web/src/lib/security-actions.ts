import {
  OrganisationDataRequestChangeResultSchema,
  OrganisationExportLinkSchema,
  SecuritySettingsChangeResultSchema,
  SupportDecisionResultSchema,
  type UpdateSecuritySettingsBody,
} from '@aos/shared';
import { apiRequest } from './api-client';
import { segment } from './query-string';

/*
  Changes on `/settings/security` and `/settings/data`, apart from the reads
  in security-api.ts. POSTs that take no input send {} because the API
  refuses an empty JSON body.
*/

const NO_INPUT = {};

export function updateSecuritySettings(body: UpdateSecuritySettingsBody) {
  return apiRequest('/settings/security', SecuritySettingsChangeResultSchema, {
    method: 'PUT',
    body,
  });
}

export type SupportDecision = 'approve' | 'deny' | 'end';

/** Approves, denies or ends Admissions OS support's access. Approval starts the clock. */
export function decideSupportRequest(requestId: string, decision: SupportDecision) {
  return apiRequest(
    `/support-access-requests/${segment(requestId)}/${decision}`,
    SupportDecisionResultSchema,
    { method: 'POST', body: NO_INPUT },
  );
}

/** Asks for the full export. Audited; one at a time. */
export function requestOrganisationExport() {
  return apiRequest(
    '/organisation-data-requests/export',
    OrganisationDataRequestChangeResultSchema,
    {
      method: 'POST',
      body: NO_INPUT,
    },
  );
}

/** A link to the export file that works for a few minutes. Audited; never store or send it. */
export function createOrganisationExportLink(requestId: string) {
  return apiRequest(
    `/organisation-data-requests/${segment(requestId)}/download`,
    OrganisationExportLinkSchema,
    { method: 'POST', body: NO_INPUT },
  );
}

/** Records a request to delete the organisation. Deletes nothing by itself. */
export function requestOrganisationDeletion(confirmOrganisationName: string) {
  return apiRequest(
    '/organisation-data-requests/deletion',
    OrganisationDataRequestChangeResultSchema,
    { method: 'POST', body: { confirmOrganisationName } },
  );
}

/** Withdraws an open deletion request. */
export function withdrawOrganisationDeletion(requestId: string) {
  return apiRequest(
    `/organisation-data-requests/${segment(requestId)}/withdraw`,
    OrganisationDataRequestChangeResultSchema,
    { method: 'POST', body: NO_INPUT },
  );
}
