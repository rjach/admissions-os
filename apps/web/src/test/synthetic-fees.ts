import { page, STUDENT_ID } from './synthetic-records';

/*
  Synthetic fee records for screen tests. Invented names and references in
  formats that cannot be real (personal-data.md, "Test data").
*/

export const INVOICE_ID = '00000000000000000000a601';
export const RECEIPT_ID = '00000000000000000000a602';
export const REFUND_ID = '00000000000000000000a603';
export const SCHEDULE_ITEM_ID = '00000000000000000000a604';
export const SECOND_SCHEDULE_ITEM_ID = '00000000000000000000a605';
export const REMITTANCE_ID = '00000000000000000000a606';

export const FEE_STUDENT = { id: STUDENT_ID, fullName: 'Synthetic Student' };
const MEMBER = { id: 'm-finance', name: 'Synthetic Finance' };

export function scheduleItemOf(overrides: Record<string, unknown> = {}) {
  return {
    id: SCHEDULE_ITEM_ID,
    name: 'Synthetic counselling fee',
    description: null,
    amountMinor: 2_500_000,
    currency: 'NPR',
    vatApplies: true,
    refusalRefundBps: 5000,
    status: 'active',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

export const SCHEDULE = page([
  scheduleItemOf(),
  scheduleItemOf({
    id: SECOND_SCHEDULE_ITEM_ID,
    name: 'Synthetic file fee',
    amountMinor: 1_000_000,
    vatApplies: false,
    refusalRefundBps: 1250,
  }),
]);

export function invoiceRowOf(overrides: Record<string, unknown> = {}) {
  return {
    id: INVOICE_ID,
    number: 'INV-000001',
    student: FEE_STUDENT,
    issuedAt: '2026-12-02T10:00:00.000Z',
    totalMinor: 2_500_000,
    receivedMinor: 1_000_000,
    outstandingMinor: 1_500_000,
    currency: 'NPR',
    paymentStatus: 'part_paid',
    ...overrides,
  };
}

export function receiptRowOf(overrides: Record<string, unknown> = {}) {
  return {
    id: RECEIPT_ID,
    number: 'RCT-000001',
    invoiceId: INVOICE_ID,
    invoiceNumber: 'INV-000001',
    student: FEE_STUDENT,
    amountMinor: 1_000_000,
    currency: 'NPR',
    channel: 'connect_ips',
    paidOn: '2026-12-03',
    state: 'live',
    recordedAt: '2026-12-03T10:00:00.000Z',
    ...overrides,
  };
}

export function refundOf(overrides: Record<string, unknown> = {}) {
  return {
    id: REFUND_ID,
    student: FEE_STUDENT,
    invoiceId: null,
    invoiceNumber: null,
    amountMinor: 500_000,
    currency: 'NPR',
    reasonCategory: 'student_withdrew',
    note: null,
    status: 'requested',
    requestedBy: MEMBER,
    requestedAt: '2026-12-04T10:00:00.000Z',
    decidedBy: null,
    decidedAt: null,
    decisionNote: null,
    payment: null,
    nextStatuses: ['approved', 'declined'],
    ...overrides,
  };
}

const LINE = {
  scheduleItemId: SCHEDULE_ITEM_ID,
  name: 'Synthetic counselling fee',
  amountMinor: 2_500_000,
  vatMinor: 0,
  totalMinor: 2_500_000,
  refusalRefundBps: 5000,
  overrideReason: null,
};

export function studentFeesOf(overrides: Record<string, unknown> = {}) {
  return {
    student: FEE_STUDENT,
    applications: [],
    invoices: [{ ...invoiceRowOf(), lines: [LINE] }],
    receipts: [receiptRowOf()],
    refunds: [],
    totals: {
      invoicedMinor: 2_500_000,
      receivedMinor: 1_000_000,
      outstandingMinor: 1_500_000,
      refundsPaidMinor: 0,
    },
    refusalRefund: null,
    truncated: false,
    currency: 'NPR',
    ...overrides,
  };
}

export const ISSUER = {
  name: 'Synthetic Consultancy',
  legalName: 'Synthetic Consultancy Private Limited',
  licenceNumber: 'SYNTHETIC-LICENCE-000',
  vatNumber: 'SYNTHETIC-PAN-000',
  branch: { id: '00000000000000000000b001', name: 'Synthetic Town Office' },
};

export function invoiceOf(overrides: Record<string, unknown> = {}) {
  return {
    ...invoiceRowOf(),
    issuer: ISSUER,
    lines: [{ ...LINE, vatMinor: 325_000, totalMinor: 2_825_000 }],
    subtotalMinor: 2_500_000,
    vatMinor: 325_000,
    totalMinor: 2_825_000,
    outstandingMinor: 1_825_000,
    vat: { rateBasisPoints: 1300, packCode: 'np', packVersion: '0.2.0' },
    issuedBy: MEMBER,
    void: null,
    receipts: [
      {
        id: RECEIPT_ID,
        number: 'RCT-000001',
        amountMinor: 1_000_000,
        paidOn: '2026-12-03',
        channel: 'connect_ips',
        state: 'live',
      },
    ],
    ...overrides,
  };
}

export function receiptOf(overrides: Record<string, unknown> = {}) {
  return {
    ...receiptRowOf(),
    issuer: ISSUER,
    bankReference: 'SYNTHETIC-REF-000',
    recordedBy: MEMBER,
    void: null,
    ...overrides,
  };
}

export function remittanceOf(applicationId: string) {
  return {
    id: REMITTANCE_ID,
    applicationId,
    bank: 'Synthetic Bank',
    paidOn: '2026-12-05',
    amountMinor: 500_000,
    currency: 'AUD',
    reference: 'SYNTHETIC-SWIFT-000',
    recordedBy: MEMBER,
    recordedAt: '2026-12-05T10:00:00.000Z',
  };
}

export const ORGANISATION = {
  id: 'org-a',
  name: 'Synthetic Consultancy',
  legalName: 'Synthetic Consultancy Private Limited',
  licenceNumber: 'SYNTHETIC-LICENCE-000',
  vatNumber: 'SYNTHETIC-PAN-000',
  paymentInstructions: null,
};
