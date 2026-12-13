import { createHash } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';

/** Only audited, completed workflows are eligible. No student or resource values leave the API. */
export const PRODUCT_EVENTS = {
  'student.create': 'student_created',
  'application.create': 'application_created',
  'portal.invite': 'portal_invited',
  'member.invite': 'staff_invited',
  'document.upload_complete': 'document_uploaded',
  'invoice.issue': 'invoice_issued',
  'compliance_report.create': 'compliance_report_generated',
  'organisation.export_request': 'organisation_export_requested',
  'document.check': 'document_processed',
  'document.extract': 'document_extracted',
  'document.compare': 'document_compared',
  'lead.enquiry': 'lead_recorded',
  'application.stage_change': 'application_stage_changed',
  'file.approve': 'student_file_approved',
  'visa_case.open': 'visa_case_opened',
  'agreement.generate': 'agreement_generated',
  'receipt.record': 'receipt_recorded',
  'grievance.create': 'grievance_recorded',
  'consent.give': 'consent_given',
  'consent.record': 'consent_given',
  'whatsapp_message.send': 'whatsapp_message_submitted',
} as const;

export type ProductAction = keyof typeof PRODUCT_EVENTS;
export interface ProductEvent {
  action: ProductAction;
  orgId: string;
  requestId: string;
}
export type CaptureProductEvent = (event: ProductEvent) => void;

/** A route request has one audited change. Its request ID gives retries of delivery the same UUID. */
export function productEventFor(
  action: string,
  orgId: string,
  requestId: string,
): ProductEvent | null {
  return Object.hasOwn(PRODUCT_EVENTS, action)
    ? { action: action as ProductAction, orgId, requestId }
    : null;
}

/** Job completions are emitted only by the runner after the job is marked succeeded. */
export function productJobEventFor(
  kind: string,
  orgId: string,
  jobId: string,
): ProductEvent | null {
  if (kind !== 'document.check' && kind !== 'document.extract' && kind !== 'document.compare') {
    return null;
  }
  return { action: kind, orgId, requestId: `job:${jobId}` };
}

export function createPostHogProductAnalytics(options: {
  apiKey: string;
  host: string;
  fetch: typeof fetch;
  logger: FastifyBaseLogger;
}): CaptureProductEvent {
  const url = new URL('/i/v0/e/', options.host).toString();
  return (event) => {
    const digest = createHash('sha256')
      .update(`${event.orgId}:${event.requestId}:${event.action}`)
      .digest('hex');
    const uuid = `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
    const body = {
      api_key: options.apiKey,
      event: PRODUCT_EVENTS[event.action],
      distinct_id: `org:${createHash('sha256').update(event.orgId).digest('hex')}`,
      uuid,
      timestamp: new Date().toISOString(),
      properties: { $process_person_profile: false },
    };
    // Telemetry never holds the response. Failure is intentionally best effort.
    void options
      .fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(3000),
      })
      .then((response) => {
        if (!response.ok)
          options.logger.warn({ status: response.status }, 'product event not delivered');
      })
      .catch(() => options.logger.warn({}, 'product event not delivered'));
  };
}
