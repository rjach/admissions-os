import {
  FundsWorksheetChangeResultSchema,
  FundsWorksheetSchema,
  RevealedHealthExaminationSchema,
  RevealedRefusalSchema,
  VisaChangeResultSchema,
  type ChangeVisaStageBody,
  type SaveFundsWorksheetBody,
  type UpdateVisaCaseBody,
} from '@aos/shared';
import { apiRequest } from './api-client';
import { segment } from './query-string';

/* Changes to visa cases, and the reads the API audits. Kept apart from the reads so loaders stay light. */

/** Opens the visa case of an application whose CoE is issued. */
export function openVisaCase(applicationId: string) {
  return apiRequest(`/applications/${segment(applicationId)}/visa-case`, VisaChangeResultSchema, {
    method: 'POST',
  });
}

/** Records or corrects the CoE, OSHC, health examination or biometrics. */
export function updateVisaCase(visaCaseId: string, body: UpdateVisaCaseBody) {
  return apiRequest(`/visa-cases/${segment(visaCaseId)}`, VisaChangeResultSchema, {
    method: 'PATCH',
    body,
  });
}

/**
 * Records a stage, with what the move carries. Recording "lodged" records
 * what a person did in ImmiAccount; nothing is sent from here.
 */
export function changeVisaStage(visaCaseId: string, body: ChangeVisaStageBody) {
  return apiRequest(`/visa-cases/${segment(visaCaseId)}/stage`, VisaChangeResultSchema, {
    method: 'POST',
    body,
  });
}

/** The health examination in clear. Audited per read. */
export function revealHealthExamination(visaCaseId: string) {
  return apiRequest(
    `/visa-cases/${segment(visaCaseId)}/reveal/health-examination`,
    RevealedHealthExaminationSchema,
    { method: 'POST' },
  );
}

/** The refusal decision date and categories in clear. Audited per read. */
export function revealRefusal(visaCaseId: string) {
  return apiRequest(`/visa-cases/${segment(visaCaseId)}/reveal/refusal`, RevealedRefusalSchema, {
    method: 'POST',
  });
}

/** The funds worksheet with its amounts. A POST because every read is audited. */
export function readFundsWorksheet(visaCaseId: string) {
  return apiRequest(
    `/visa-cases/${segment(visaCaseId)}/funds-worksheet/read`,
    FundsWorksheetSchema,
    {
      method: 'POST',
    },
  );
}

/** Saves the whole worksheet; the API works the sums out again with the current pack figures. */
export function saveFundsWorksheet(visaCaseId: string, body: SaveFundsWorksheetBody) {
  return apiRequest(
    `/visa-cases/${segment(visaCaseId)}/funds-worksheet`,
    FundsWorksheetChangeResultSchema,
    { method: 'PUT', body },
  );
}
