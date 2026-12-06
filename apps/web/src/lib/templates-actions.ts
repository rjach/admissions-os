import {
  InstallDefaultTemplatesResultSchema,
  TemplateChangeResultSchema,
  type CreateTemplateBody,
  type UpdateTemplateBody,
} from '@aos/shared';
import { apiRequest } from './api-client';
import { segment } from './query-string';

/* Changes to templates. The owner only (`template.manage`). */

export function createTemplate(body: CreateTemplateBody) {
  return apiRequest('/templates', TemplateChangeResultSchema, { method: 'POST', body });
}

/** Saves new text as the next version. Earlier versions are kept, and past agreements keep theirs. */
export function addTemplateVersion(templateId: string, body: string) {
  return apiRequest(`/templates/${segment(templateId)}/versions`, TemplateChangeResultSchema, {
    method: 'POST',
    body: { body },
  });
}

/** Renames or archives a template. */
export function updateTemplate(templateId: string, body: UpdateTemplateBody) {
  return apiRequest(`/templates/${segment(templateId)}`, TemplateChangeResultSchema, {
    method: 'PATCH',
    body,
  });
}

/** Installs the starting templates the organisation does not have yet. @returns how many */
export function installDefaultTemplates() {
  return apiRequest('/templates/defaults', InstallDefaultTemplatesResultSchema, {
    method: 'POST',
    body: {},
  });
}
