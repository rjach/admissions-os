import {
  FeeScheduleItemSchema,
  FeeSchedulePublicationSchema,
  FeeStudentSearchResultSchema,
  InvoiceListItemSchema,
  InvoiceSchema,
  OwedAfterRefusalItemSchema,
  pageOf,
  ReceiptListItemSchema,
  ReceiptSchema,
  RefundSchema,
  RemittanceSchema,
  StudentFeesSchema,
  VatTermsSchema,
  type FeeScheduleStatus,
  type InvoicePaymentStatus,
  type ReceiptState,
  type RefundStatus,
} from '@aos/shared';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { apiRequest } from './api-client';
import { segment, withQuery } from './query-string';

/*
  Reads for `/fees`, one student's fees, the printable invoice and receipt,
  and an application's remittances. Changes are in fees-actions.ts.
*/

const SchedulePageSchema = pageOf(FeeScheduleItemSchema);
const InvoicePageSchema = pageOf(InvoiceListItemSchema);
const ReceiptPageSchema = pageOf(ReceiptListItemSchema);
const RefundPageSchema = pageOf(RefundSchema);
const OwedPageSchema = pageOf(OwedAfterRefusalItemSchema);
const RemittancePageSchema = pageOf(RemittanceSchema);

/** The most a page holds. The schedule picker takes one page: a consultancy has a short fee list. */
const SCHEDULE_PICKER_SIZE = 100;
/** Names offered while searching for a student. */
const STUDENT_SEARCH_SIZE = 20;

export const feeKeys = {
  all: () => ['fees'] as const,
  lists: () => [...feeKeys.all(), 'list'] as const,
  invoices: (status?: InvoicePaymentStatus) =>
    [...feeKeys.lists(), 'invoices', status ?? 'all'] as const,
  receipts: (state?: ReceiptState) => [...feeKeys.lists(), 'receipts', state ?? 'all'] as const,
  refunds: (status?: RefundStatus) => [...feeKeys.lists(), 'refunds', status ?? 'all'] as const,
  owed: () => [...feeKeys.lists(), 'owed'] as const,
  schedule: () => [...feeKeys.all(), 'schedule'] as const,
  scheduleList: (status: FeeScheduleStatus) => [...feeKeys.schedule(), status] as const,
  schedulePicker: () => [...feeKeys.schedule(), 'picker'] as const,
  publication: () => [...feeKeys.schedule(), 'publication'] as const,
  vatTerms: () => [...feeKeys.all(), 'vat-terms'] as const,
  student: (studentId: string) => [...feeKeys.all(), 'student', studentId] as const,
  studentSearch: (text: string) => [...feeKeys.all(), 'student-search', text] as const,
  invoice: (invoiceId: string) => [...feeKeys.all(), 'invoice', invoiceId] as const,
  receipt: (receiptId: string) => [...feeKeys.all(), 'receipt', receiptId] as const,
  remittances: (applicationId: string) => [...feeKeys.all(), 'remittances', applicationId] as const,
};

function cursorPaged<TPage extends { nextCursor: string | null }>(
  queryKey: readonly unknown[],
  load: (cursor: string | null, signal: AbortSignal) => Promise<TPage>,
) {
  return infiniteQueryOptions({
    queryKey,
    queryFn: ({ pageParam, signal }) => load(pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/** Invoices in the person's fee scope, newest first, optionally of one payment status. */
export function invoiceListQueryOptions(status?: InvoicePaymentStatus) {
  return cursorPaged(feeKeys.invoices(status), (cursor, signal) =>
    apiRequest(withQuery('/invoices', { status, cursor }), InvoicePageSchema, { signal }),
  );
}

export function receiptListQueryOptions(state?: ReceiptState) {
  return cursorPaged(feeKeys.receipts(state), (cursor, signal) =>
    apiRequest(withQuery('/receipts', { state, cursor }), ReceiptPageSchema, { signal }),
  );
}

export function refundListQueryOptions(status?: RefundStatus) {
  return cursorPaged(feeKeys.refunds(status), (cursor, signal) =>
    apiRequest(withQuery('/refunds', { status, cursor }), RefundPageSchema, { signal }),
  );
}

/** Students with a refused visa and a refund still owed under the consultancy's own terms. */
export function owedAfterRefusalQueryOptions() {
  return cursorPaged(feeKeys.owed(), (cursor, signal) =>
    apiRequest(withQuery('/fees/owed-after-refusal', { cursor }), OwedPageSchema, { signal }),
  );
}

export function scheduleListQueryOptions(status: FeeScheduleStatus) {
  return cursorPaged(feeKeys.scheduleList(status), (cursor, signal) =>
    apiRequest(withQuery('/fee-schedule', { status, cursor }), SchedulePageSchema, { signal }),
  );
}

/** The active schedule, one page, for adding lines to an invoice. */
export const schedulePickerQueryOptions = queryOptions({
  queryKey: feeKeys.schedulePicker(),
  queryFn: ({ signal }) =>
    apiRequest(
      withQuery('/fee-schedule', { status: 'active', limit: SCHEDULE_PICKER_SIZE }),
      SchedulePageSchema,
      { signal },
    ),
});

/** The organisation's VAT number and the pack's VAT rate, for working out VAT before issuing. */
export const vatTermsQueryOptions = queryOptions({
  queryKey: feeKeys.vatTerms(),
  queryFn: ({ signal }) => apiRequest('/fees/vat-terms', VatTermsSchema, { signal }),
});

/** The active schedule as plain text, for the consultancy's own website. */
export const publicationQueryOptions = queryOptions({
  queryKey: feeKeys.publication(),
  queryFn: ({ signal }) =>
    apiRequest('/fee-schedule/publication', FeeSchedulePublicationSchema, { signal }),
});

/**
 * Students in the person's fee scope whose name matches. The text travels in
 * the body, never the address (personal-data.md).
 */
export function feeStudentSearchQueryOptions(text: string) {
  return queryOptions({
    queryKey: feeKeys.studentSearch(text),
    queryFn: ({ signal }) =>
      apiRequest('/fees/students/search', FeeStudentSearchResultSchema, {
        method: 'POST',
        body: { text, limit: STUDENT_SEARCH_SIZE },
        signal,
      }),
  });
}

/** One student's invoices, receipts, refunds, totals and any refund owed after a refusal. */
export function studentFeesQueryOptions(studentId: string) {
  return queryOptions({
    queryKey: feeKeys.student(studentId),
    queryFn: ({ signal }) =>
      apiRequest(`/students/${segment(studentId)}/fees`, StudentFeesSchema, { signal }),
  });
}

export function invoiceQueryOptions(invoiceId: string) {
  return queryOptions({
    queryKey: feeKeys.invoice(invoiceId),
    queryFn: ({ signal }) =>
      apiRequest(`/invoices/${segment(invoiceId)}`, InvoiceSchema, { signal }),
  });
}

export function receiptQueryOptions(receiptId: string) {
  return queryOptions({
    queryKey: feeKeys.receipt(receiptId),
    queryFn: ({ signal }) =>
      apiRequest(`/receipts/${segment(receiptId)}`, ReceiptSchema, { signal }),
  });
}

/** Money sent to the institution for one application, newest first. */
export function remittancesQueryOptions(applicationId: string) {
  return cursorPaged(feeKeys.remittances(applicationId), (cursor, signal) =>
    apiRequest(
      withQuery(`/applications/${segment(applicationId)}/remittances`, { cursor }),
      RemittancePageSchema,
      { signal },
    ),
  );
}
