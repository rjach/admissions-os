import { defineJob } from '../../platform/jobs';

/** Builds the organisation's full export zip and stores it (docs/12-platform-admin.md). */
export const ORGANISATION_EXPORT_JOB = defineJob({
  kind: 'organisation.export',
  payloadIds: ['organisationDataRequestId'],
  resourceType: 'organisation_data_request',
  resourceKey: 'organisationDataRequestId',
  maxAttempts: 3,
  // Exporting and paying stay open while suspended (docs/12-platform-admin.md, "Suspension").
  runsWhileSuspended: true,
});

/** Deletes an export file once its 7 days are over. Queued, with its run time, by the export. */
export const ORGANISATION_EXPORT_EXPIRE_JOB = defineJob({
  kind: 'organisation.export_expire',
  payloadIds: ['organisationDataRequestId'],
  resourceType: 'organisation_data_request',
  resourceKey: 'organisationDataRequestId',
  maxAttempts: 5,
  // The 7-day deletion of the file must not wait for a restore.
  runsWhileSuspended: true,
});
