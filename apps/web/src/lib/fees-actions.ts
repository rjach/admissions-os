import {
  FeeScheduleChangeResultSchema,
  InvoiceChangeResultSchema,
  ReceiptChangeResultSchema,
  RefundChangeResultSchema,
  RemittanceChangeResultSchema,
  type CreateFeeScheduleItemBody,
  type DecideRefundBody,
  type IssueInvoiceBody,
  type RecordReceiptBody,
  type RecordRefundPaymentBody,
  type RecordRemittanceBody,
  type RequestRefundBody,
  type UpdateFeeScheduleItemBody,
} from '@aos/shared';
import { apiRequest } from './api-client';
import { segment } from './query-string';

/* Changes to fees, apart from the reads in fees-api.ts. Each is audited by the API. */

export function createScheduleItem(body: CreateFeeScheduleItemBody) {
  return apiRequest('/fee-schedule', FeeScheduleChangeResultSchema, { method: 'POST', body });
}

/** Sends only what changed. Invoices already issued keep their own copy. */
export function updateScheduleItem(scheduleItemId: string, body: UpdateFeeScheduleItemBody) {
  return apiRequest(`/fee-schedule/${segment(scheduleItemId)}`, FeeScheduleChangeResultSchema, {
    method: 'PATCH',
    body,
  });
}

/** Archived, never deleted: an issued invoice still names it. */
export function archiveScheduleItem(scheduleItemId: string) {
  return apiRequest(
    `/fee-schedule/${segment(scheduleItemId)}/archive`,
    FeeScheduleChangeResultSchema,
    { method: 'POST' },
  );
}

export function issueInvoice(body: IssueInvoiceBody) {
  return apiRequest('/invoices', InvoiceChangeResultSchema, { method: 'POST', body });
}

export function voidInvoice(invoiceId: string, reason: string) {
  return apiRequest(`/invoices/${segment(invoiceId)}/void`, InvoiceChangeResultSchema, {
    method: 'POST',
    body: { reason },
  });
}

/** Records a payment the consultancy's bank received against an invoice, and numbers its receipt. */
export function recordReceipt(invoiceId: string, body: RecordReceiptBody) {
  return apiRequest(`/invoices/${segment(invoiceId)}/receipts`, ReceiptChangeResultSchema, {
    method: 'POST',
    body,
  });
}

export function voidReceipt(receiptId: string, reason: string) {
  return apiRequest(`/receipts/${segment(receiptId)}/void`, ReceiptChangeResultSchema, {
    method: 'POST',
    body: { reason },
  });
}

export function requestRefund(studentId: string, body: RequestRefundBody) {
  return apiRequest(`/students/${segment(studentId)}/refunds`, RefundChangeResultSchema, {
    method: 'POST',
    body,
  });
}

/** The owner approves or declines. Nothing is paid by this. */
export function decideRefund(refundId: string, body: DecideRefundBody) {
  return apiRequest(`/refunds/${segment(refundId)}/decision`, RefundChangeResultSchema, {
    method: 'POST',
    body,
  });
}

/** Records a refund the consultancy has already paid from its bank. */
export function recordRefundPayment(refundId: string, body: RecordRefundPaymentBody) {
  return apiRequest(`/refunds/${segment(refundId)}/payment`, RefundChangeResultSchema, {
    method: 'POST',
    body,
  });
}

/** Records money the bank sent to the institution. Refused until the NOC is issued. */
export function recordRemittance(applicationId: string, body: RecordRemittanceBody) {
  return apiRequest(
    `/applications/${segment(applicationId)}/remittances`,
    RemittanceChangeResultSchema,
    { method: 'POST', body },
  );
}
