import { defineJob } from '../../platform/jobs';

/**
 * The background jobs of the documents area. Payloads are IDs only.
 * Handlers are in document-jobs.ts; routes queue them in their own transaction.
 */

/** The upload check of one file: scan, then release to documents or reject. */
export const DOCUMENT_CHECK_JOB = defineJob({
  kind: 'document.check',
  payloadIds: ['studentId', 'documentId'],
  resourceType: 'document',
  resourceKey: 'documentId',
  // A scan that cannot finish (clamd restarting, the store slow) is retried for
  // about five minutes in all (10 s, 20 s, 40 s, 80 s, 160 s apart), then fails.
  maxAttempts: 6,
});

/** A model reads one current checklist file. Each attempt may cost money, so few. */
export const DOCUMENT_EXTRACT_JOB = defineJob({
  kind: 'document.extract',
  payloadIds: ['studentId', 'documentId'],
  resourceType: 'document',
  resourceKey: 'documentId',
  maxAttempts: 3,
});

/** Compares the latest readings of one student's current documents and records findings. */
export const DOCUMENT_COMPARE_JOB = defineJob({
  kind: 'document.compare',
  payloadIds: ['studentId'],
  resourceType: 'student',
  resourceKey: 'studentId',
  maxAttempts: 3,
});
