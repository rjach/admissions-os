import {
  ApplicationChangeResultSchema,
  type ApplicationStage,
  type CreateApplicationBody,
  type RecordNocBody,
  type UpdateApplicationBody,
} from '@aos/shared';
import { apiRequest } from './api-client';
import { segment } from './query-string';

/* Changes to applications. Kept apart from the reads so route loaders stay light. */

/** Starts an application in `preparing`. The API checks the student and provider gates first. */
export function createApplication(studentId: string, body: CreateApplicationBody) {
  return apiRequest(`/students/${segment(studentId)}/applications`, ApplicationChangeResultSchema, {
    method: 'POST',
    body,
  });
}

/** Changes the course, intake or the provider's own reference. */
export function updateApplication(applicationId: string, body: UpdateApplicationBody) {
  return apiRequest(`/applications/${segment(applicationId)}`, ApplicationChangeResultSchema, {
    method: 'PATCH',
    body,
  });
}

/**
 * Records a stage. Recording "submitted" records what a person did in the
 * provider's portal; nothing is sent to the provider from here.
 */
export function changeApplicationStage(applicationId: string, stage: ApplicationStage) {
  return apiRequest(
    `/applications/${segment(applicationId)}/stage`,
    ApplicationChangeResultSchema,
    { method: 'POST', body: { stage } },
  );
}

/** Records the NOC on an application: applied, or issued with its number. Replaces what was there. */
export function recordNoc(applicationId: string, body: RecordNocBody) {
  return apiRequest(`/applications/${segment(applicationId)}/noc`, ApplicationChangeResultSchema, {
    method: 'PUT',
    body,
  });
}
