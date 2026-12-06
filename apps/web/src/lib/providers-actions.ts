import {
  ProviderChangeResultSchema,
  RegistrationCheckResultSchema,
  type CreateProviderBody,
  type RecordRegistrationCheckBody,
  type UpdateProviderBody,
} from '@aos/shared';
import { apiRequest } from './api-client';
import { segment } from './query-string';

/*
  Changes to providers. Owners and branch managers only (`provider.manage`).
  Kept apart from the reads so route loaders stay light.
*/

export function createProvider(body: CreateProviderBody) {
  return apiRequest('/providers', ProviderChangeResultSchema, { method: 'POST', body });
}

/** Changes details, or archives and restores with `archived`. */
export function updateProvider(providerId: string, body: UpdateProviderBody) {
  return apiRequest(`/providers/${segment(providerId)}`, ProviderChangeResultSchema, {
    method: 'PATCH',
    body,
  });
}

/** Records what a person read on the official register, where and when. */
export function recordRegistrationCheck(providerId: string, body: RecordRegistrationCheckBody) {
  return apiRequest(
    `/providers/${segment(providerId)}/registration-checks`,
    RegistrationCheckResultSchema,
    { method: 'POST', body },
  );
}
