import {
  ApplicationParamsSchema,
  CreateFeeScheduleItemBodySchema,
  DecideRefundBodySchema,
  FeeScheduleChangeResultSchema,
  FeeScheduleItemParamsSchema,
  FeeScheduleItemSchema,
  FeeSchedulePublicationSchema,
  FeeScheduleQuerySchema,
  FeeStudentSearchBodySchema,
  FeeStudentSearchResultSchema,
  InvoiceChangeResultSchema,
  InvoiceListItemSchema,
  InvoiceListQuerySchema,
  InvoiceParamsSchema,
  InvoiceSchema,
  IssueInvoiceBodySchema,
  OwedAfterRefusalItemSchema,
  PageQuerySchema,
  pageOf,
  ReceiptChangeResultSchema,
  ReceiptListItemSchema,
  ReceiptListQuerySchema,
  ReceiptParamsSchema,
  ReceiptSchema,
  RecordReceiptBodySchema,
  RecordRefundPaymentBodySchema,
  RecordRemittanceBodySchema,
  RefundChangeResultSchema,
  RefundListQuerySchema,
  RefundParamsSchema,
  RefundSchema,
  RemittanceChangeResultSchema,
  RemittanceSchema,
  RequestRefundBodySchema,
  StudentFeesSchema,
  StudentParamsSchema,
  UpdateFeeScheduleItemBodySchema,
  VatTermsSchema,
  VoidBodySchema,
} from '@aos/shared';
import type { PackLibrary } from '@aos/shared/packs';
import {
  tenantRoute,
  type RegisteredRoute,
  type TenantHandlerContext,
} from '../../platform/http/route';
import { findActorMemberId } from '../members';
import { listOwedAfterRefusal, readStudentFees, searchFeeStudents } from './fee-views.service';
import { retryableFeeChange, type FeeWork } from './fee-work';
import {
  issueInvoice,
  listInvoices,
  readInvoice,
  resolveVatTerms,
  voidInvoice,
} from './invoices.service';
import { listReceipts, readReceipt, recordReceipt, voidReceipt } from './receipts.service';
import { decideRefund, listRefunds, recordRefundPayment, requestRefund } from './refunds.service';
import { listRemittances, recordRemittance } from './remittances.service';
import {
  archiveScheduleItem,
  createScheduleItem,
  listSchedule,
  publishSchedule,
  updateScheduleItem,
} from './schedule.service';

export interface FeeDependencies {
  clock: () => Date;
  /** The VAT rate comes from the `np` pack. */
  packs: PackLibrary;
}

const scheduleResource = (result: { scheduleItemId: string }) => ({
  type: 'fee_schedule_item',
  id: result.scheduleItemId,
});
const invoiceResource = (result: { invoiceId: string }) => ({
  type: 'invoice',
  id: result.invoiceId,
});
const receiptResource = (result: { receiptId: string }) => ({
  type: 'receipt',
  id: result.receiptId,
});
const refundResource = (result: { refundId: string }) => ({ type: 'refund', id: result.refundId });

/**
 * Fee routes (Release 1, area 6): the schedule and its plain-text copy, the
 * `/fees` lists, a student's fees, invoices, receipts, refunds and the
 * remittance on an application. Every change runs in the route's
 * transaction with its audit event; a change that lost a race with another
 * answers a conflict the client may retry.
 *
 * @param dependencies - The clock and the country packs
 * @returns The routes, for routes.ts
 */
export function feeRoutes(dependencies: FeeDependencies): RegisteredRoute[] {
  const { clock, packs } = dependencies;

  async function feeWork<TBody, TQuery, TParams>(
    context: TenantHandlerContext<TBody, TQuery, TParams>,
  ): Promise<FeeWork> {
    return {
      db: context.db,
      actor: context.actor,
      memberId: await findActorMemberId(context.db, context.actor),
      now: clock(),
      packs,
      requestId: context.requestId,
    };
  }

  return [
    // ---------- Schedule ----------
    tenantRoute({
      method: 'GET',
      url: '/fee-schedule',
      action: 'fee.read',
      input: { query: FeeScheduleQuerySchema },
      output: pageOf(FeeScheduleItemSchema),
      handler: ({ db, query }) => listSchedule(db, query),
    }),
    tenantRoute({
      method: 'GET',
      url: '/fee-schedule/publication',
      action: 'fee.read',
      output: FeeSchedulePublicationSchema,
      handler: ({ db, directory, actor }) => publishSchedule(db, directory, actor, clock()),
    }),
    tenantRoute({
      method: 'POST',
      url: '/fee-schedule',
      action: 'fee_schedule.manage',
      input: { body: CreateFeeScheduleItemBodySchema },
      output: FeeScheduleChangeResultSchema,
      audit: { action: 'fee_schedule.create', resource: scheduleResource },
      handler: async (context) => createScheduleItem(await feeWork(context), context.body),
    }),
    tenantRoute({
      method: 'PATCH',
      url: '/fee-schedule/:scheduleItemId',
      action: 'fee_schedule.manage',
      input: { params: FeeScheduleItemParamsSchema, body: UpdateFeeScheduleItemBodySchema },
      output: FeeScheduleChangeResultSchema,
      audit: { action: 'fee_schedule.update', resource: scheduleResource },
      handler: async (context) =>
        updateScheduleItem(await feeWork(context), {
          scheduleItemId: context.params.scheduleItemId,
          body: context.body,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/fee-schedule/:scheduleItemId/archive',
      action: 'fee_schedule.manage',
      input: { params: FeeScheduleItemParamsSchema },
      output: FeeScheduleChangeResultSchema,
      audit: { action: 'fee_schedule.archive', resource: scheduleResource },
      handler: async (context) =>
        archiveScheduleItem(await feeWork(context), context.params.scheduleItemId),
    }),

    // ---------- Students, as fees see them ----------
    tenantRoute({
      method: 'POST',
      url: '/fees/students/search',
      action: 'fee.read',
      // Open while suspended, and to a support session: a read sent as a POST.
      allowedWhileSuspended: true,
      allowedForSupport: true,
      input: { body: FeeStudentSearchBodySchema },
      output: FeeStudentSearchResultSchema,
      audit: { action: 'fee.student_search', resource: () => ({ type: 'student', id: 'search' }) },
      handler: async ({ db, actor, body }) =>
        searchFeeStudents(db, actor, await findActorMemberId(db, actor), body),
    }),
    tenantRoute({
      method: 'GET',
      url: '/students/:studentId/fees',
      action: 'fee.read',
      input: { params: StudentParamsSchema },
      output: StudentFeesSchema,
      handler: async ({ db, actor, params }) =>
        readStudentFees(db, actor, await findActorMemberId(db, actor), params.studentId),
    }),
    tenantRoute({
      method: 'GET',
      url: '/fees/owed-after-refusal',
      action: 'fee.read',
      input: { query: PageQuerySchema },
      output: pageOf(OwedAfterRefusalItemSchema),
      handler: async ({ db, actor, query }) =>
        listOwedAfterRefusal(db, actor, await findActorMemberId(db, actor), query),
    }),

    // ---------- Invoices ----------
    // VAT and its rate as an invoice issued now would use them, for the issue dialog's totals.
    tenantRoute({
      method: 'GET',
      url: '/fees/vat-terms',
      // Counsellors work out a quote with it; they already see VAT on the invoices they read.
      action: 'fee.read',
      output: VatTermsSchema,
      handler: ({ db }) => resolveVatTerms(db, packs),
    }),
    tenantRoute({
      method: 'GET',
      url: '/invoices',
      action: 'fee.read',
      input: { query: InvoiceListQuerySchema },
      output: pageOf(InvoiceListItemSchema),
      handler: async ({ db, actor, query }) =>
        listInvoices(db, actor, await findActorMemberId(db, actor), query),
    }),
    tenantRoute({
      method: 'GET',
      url: '/invoices/:invoiceId',
      action: 'fee.read',
      input: { params: InvoiceParamsSchema },
      output: InvoiceSchema,
      handler: async ({ db, directory, actor, params }) =>
        readInvoice(db, directory, actor, await findActorMemberId(db, actor), params.invoiceId),
    }),
    tenantRoute({
      method: 'POST',
      url: '/invoices',
      action: 'invoice.issue',
      input: { body: IssueInvoiceBodySchema },
      output: InvoiceChangeResultSchema,
      audit: { action: 'invoice.issue', resource: invoiceResource },
      handler: async (context) => {
        const work = await feeWork(context);
        return retryableFeeChange(() => issueInvoice(work, context.body));
      },
    }),
    tenantRoute({
      method: 'POST',
      url: '/invoices/:invoiceId/void',
      action: 'invoice.void',
      input: { params: InvoiceParamsSchema, body: VoidBodySchema },
      output: InvoiceChangeResultSchema,
      audit: { action: 'invoice.void', resource: invoiceResource },
      handler: async (context) => {
        const work = await feeWork(context);
        return retryableFeeChange(() =>
          voidInvoice(work, { invoiceId: context.params.invoiceId, body: context.body }),
        );
      },
    }),

    // ---------- Receipts ----------
    tenantRoute({
      method: 'GET',
      url: '/receipts',
      action: 'fee.read',
      input: { query: ReceiptListQuerySchema },
      output: pageOf(ReceiptListItemSchema),
      handler: async ({ db, actor, query }) =>
        listReceipts(db, actor, await findActorMemberId(db, actor), query),
    }),
    tenantRoute({
      method: 'GET',
      url: '/receipts/:receiptId',
      action: 'fee.read',
      input: { params: ReceiptParamsSchema },
      output: ReceiptSchema,
      handler: async ({ db, directory, actor, params }) =>
        readReceipt(db, directory, actor, await findActorMemberId(db, actor), params.receiptId),
    }),
    tenantRoute({
      method: 'POST',
      url: '/invoices/:invoiceId/receipts',
      action: 'receipt.record',
      input: { params: InvoiceParamsSchema, body: RecordReceiptBodySchema },
      output: ReceiptChangeResultSchema,
      audit: { action: 'receipt.record', resource: receiptResource },
      // Open while suspended (founder, 10 December 2026): Nepali fee rules, money received must still be receipted.
      allowedWhileSuspended: true,
      handler: async (context) => {
        const work = await feeWork(context);
        return retryableFeeChange(() =>
          recordReceipt(work, { invoiceId: context.params.invoiceId, body: context.body }),
        );
      },
    }),
    tenantRoute({
      method: 'POST',
      url: '/receipts/:receiptId/void',
      action: 'receipt.void',
      input: { params: ReceiptParamsSchema, body: VoidBodySchema },
      output: ReceiptChangeResultSchema,
      audit: { action: 'receipt.void', resource: receiptResource },
      handler: async (context) => {
        const work = await feeWork(context);
        return retryableFeeChange(() =>
          voidReceipt(work, { receiptId: context.params.receiptId, body: context.body }),
        );
      },
    }),

    // ---------- Refunds ----------
    tenantRoute({
      method: 'GET',
      url: '/refunds',
      action: 'fee.read',
      input: { query: RefundListQuerySchema },
      output: pageOf(RefundSchema),
      handler: async ({ db, actor, query }) =>
        listRefunds(db, actor, await findActorMemberId(db, actor), query),
    }),
    tenantRoute({
      method: 'POST',
      url: '/students/:studentId/refunds',
      action: 'refund.request',
      input: { params: StudentParamsSchema, body: RequestRefundBodySchema },
      output: RefundChangeResultSchema,
      audit: { action: 'refund.request', resource: refundResource },
      handler: async (context) => {
        const work = await feeWork(context);
        return retryableFeeChange(() =>
          requestRefund(work, { studentId: context.params.studentId, body: context.body }),
        );
      },
    }),
    tenantRoute({
      method: 'POST',
      url: '/refunds/:refundId/decision',
      action: 'refund.decide',
      input: { params: RefundParamsSchema, body: DecideRefundBodySchema },
      output: RefundChangeResultSchema,
      audit: { action: 'refund.decide', resource: refundResource },
      // Open while suspended (founder, 10 December 2026): Nepali fee rules, a refund owed must still be decided.
      allowedWhileSuspended: true,
      handler: async (context) => {
        const work = await feeWork(context);
        return retryableFeeChange(() =>
          decideRefund(work, { refundId: context.params.refundId, body: context.body }),
        );
      },
    }),
    tenantRoute({
      method: 'POST',
      url: '/refunds/:refundId/payment',
      action: 'refund.record_payment',
      input: { params: RefundParamsSchema, body: RecordRefundPaymentBodySchema },
      output: RefundChangeResultSchema,
      audit: { action: 'refund.record_payment', resource: refundResource },
      // Open while suspended (founder, 10 December 2026): Nepali fee rules, a refund paid must still be recorded.
      allowedWhileSuspended: true,
      handler: async (context) => {
        const work = await feeWork(context);
        return retryableFeeChange(() =>
          recordRefundPayment(work, { refundId: context.params.refundId, body: context.body }),
        );
      },
    }),

    // ---------- Remittance to the institution ----------
    tenantRoute({
      method: 'GET',
      url: '/applications/:applicationId/remittances',
      action: 'remittance.read',
      input: { params: ApplicationParamsSchema, query: PageQuerySchema },
      output: pageOf(RemittanceSchema),
      handler: async ({ db, actor, params, query }) =>
        listRemittances(db, actor, await findActorMemberId(db, actor), {
          applicationId: params.applicationId,
          page: query,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/applications/:applicationId/remittances',
      action: 'remittance.record',
      input: { params: ApplicationParamsSchema, body: RecordRemittanceBodySchema },
      output: RemittanceChangeResultSchema,
      audit: {
        action: 'remittance.record',
        resource: (result) => ({ type: 'remittance', id: result.remittanceId }),
      },
      handler: async (context) =>
        recordRemittance(await feeWork(context), {
          applicationId: context.params.applicationId,
          body: context.body,
        }),
    }),
  ];
}
