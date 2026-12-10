import { describe, expect, it } from 'vitest';
import { apiError, fakeApi, ok } from '@/test/fake-api';
import { COMPLIANCE_DOCUMENT_ID, CSV_FILE, GRIEVANCE_ID } from '@/test/synthetic-compliance';
import { ApiError } from './api-client';
import {
  changeGrievanceStatus,
  completeAndCheckComplianceUpload,
  exportAuditEvents,
  requestComplianceUploadTicket,
} from './compliance-actions';
import { pollUploadCheck } from './upload-polling';

const COMPLETE = `POST /compliance/documents/${COMPLIANCE_DOCUMENT_ID}/complete`;
const CHECK = `GET /compliance/documents/${COMPLIANCE_DOCUMENT_ID}/check`;

function outcome(value: 'clean' | 'pending' | 'rejected', rejectionReason: string | null = null) {
  return ok({ documentId: COMPLIANCE_DOCUMENT_ID, outcome: value, rejectionReason });
}

describe('compliance uploads', () => {
  it('asks for a ticket for the record the file belongs to', async () => {
    const api = fakeApi({
      'POST /compliance/documents/upload-ticket': ok({
        documentId: COMPLIANCE_DOCUMENT_ID,
        uploadUrl: 'https://storage.synthetic.invalid/upload',
        fields: { signature: 'synthetic' },
      }),
    });
    const ticket = await requestComplianceUploadTicket({
      purpose: 'licence',
      subjectId: GRIEVANCE_ID,
    });
    expect(ticket.documentId).toBe(COMPLIANCE_DOCUMENT_ID);
    expect(api.calls[0]?.body).toEqual({ purpose: 'licence', subjectId: GRIEVANCE_ID });
  });

  it('returns at once when the check has already finished', async () => {
    const api = fakeApi({ [COMPLETE]: outcome('rejected', 'malware') });
    const result = await completeAndCheckComplianceUpload(COMPLIANCE_DOCUMENT_ID);
    expect(result).toEqual({
      documentId: COMPLIANCE_DOCUMENT_ID,
      outcome: 'rejected',
      rejectionReason: 'malware',
    });
    expect(api.callsTo(CHECK)).toHaveLength(0);
  });

  it('asks for the check until it is no longer pending', async () => {
    const answers: ('pending' | 'clean')[] = ['pending', 'pending', 'clean'];
    let reads = 0;
    const result = await pollUploadCheck(
      () => {
        reads += 1;
        return Promise.resolve({ outcome: answers.shift() ?? 'clean' });
      },
      undefined,
      1,
    );
    expect(result.outcome).toBe('clean');
    expect(reads).toBe(3);
  });

  it('stops waiting when the person leaves', async () => {
    fakeApi({ [COMPLETE]: outcome('pending'), [CHECK]: outcome('pending') });
    const controller = new AbortController();
    const waiting = completeAndCheckComplianceUpload(COMPLIANCE_DOCUMENT_ID, controller.signal);
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('passes a refusal on as an ApiError with its code', async () => {
    fakeApi({ [COMPLETE]: apiError('storage_not_configured') });
    await expect(completeAndCheckComplianceUpload(COMPLIANCE_DOCUMENT_ID)).rejects.toMatchObject({
      code: 'storage_not_configured',
    });
  });
});

describe('grievance status', () => {
  it('sends the status and the note', async () => {
    const api = fakeApi({
      [`POST /grievances/${GRIEVANCE_ID}/status`]: ok({ grievanceId: GRIEVANCE_ID }),
    });
    await changeGrievanceStatus(GRIEVANCE_ID, { status: 'closed', note: 'Withdrawn' });
    expect(api.calls[0]?.body).toEqual({ status: 'closed', note: 'Withdrawn' });
  });

  it('passes a refused move on as a conflict', async () => {
    fakeApi({
      [`POST /grievances/${GRIEVANCE_ID}/status`]: apiError('conflict', [
        { path: 'status', message: 'closed_to_in_progress' },
      ]),
    });
    const failure = await changeGrievanceStatus(GRIEVANCE_ID, { status: 'in_progress' }).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ code: 'conflict' });
  });
});

describe('audit export', () => {
  it('sends the filter in the body and returns the file', async () => {
    const api = fakeApi({ 'POST /audit-events/export': ok(CSV_FILE) });
    const file = await exportAuditEvents({ from: '2026-12-01', action: 'student.create' });
    expect(file).toEqual(CSV_FILE);
    expect(api.calls[0]?.body).toEqual({ from: '2026-12-01', action: 'student.create' });
  });

  it('passes a refusal on with its code', async () => {
    fakeApi({ 'POST /audit-events/export': apiError('forbidden') });
    await expect(exportAuditEvents({})).rejects.toMatchObject({ code: 'forbidden' });
  });
});
