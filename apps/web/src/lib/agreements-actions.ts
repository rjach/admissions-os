import {
  AgreementChangeResultSchema,
  UploadTicketSchema,
  type AGREEMENT_SEND_CHANNELS,
  type GenerateAgreementBody,
} from '@aos/shared';
import { apiRequest } from './api-client';
import { segment } from './query-string';

/* Changes to a student's service agreement. We send nothing to the student ourselves. */

function agreementPath(studentId: string, agreementId: string): string {
  return `/students/${segment(studentId)}/agreements/${segment(agreementId)}`;
}

/** Generates an agreement from a template. Any open agreement is replaced. */
export function generateAgreement(studentId: string, body: GenerateAgreementBody) {
  return apiRequest(`/students/${segment(studentId)}/agreements`, AgreementChangeResultSchema, {
    method: 'POST',
    body,
  });
}

/** Records how the agreement reached the student. A person handed it over; nothing is sent from here. */
export function recordAgreementSent(
  studentId: string,
  agreementId: string,
  channel: (typeof AGREEMENT_SEND_CHANNELS)[number],
) {
  return apiRequest(`${agreementPath(studentId, agreementId)}/sent`, AgreementChangeResultSchema, {
    method: 'POST',
    body: { channel },
  });
}

/** A ticket to upload the signed copy. Completed through completeUpload, which signs the agreement. */
export function requestAgreementUploadTicket(studentId: string, agreementId: string) {
  return apiRequest(`${agreementPath(studentId, agreementId)}/upload-ticket`, UploadTicketSchema, {
    method: 'POST',
    body: {},
  });
}
