import type {
  PlatformIssueWarning,
  PlatformInvoiceStatus,
  PlatformPaymentStatus,
} from '@aos/shared';

/*
  How billing codes from the API are named on screen. Whole phrases, so each
  can be translated as one.
*/

type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

/** What finance should know before issuing a draft. Never blocks issuing. */
export const ISSUE_WARNING_TEXT: Record<PlatformIssueWarning, string> = {
  buyer_vat_number_missing:
    'This organisation has no PAN or VAT number in its profile, so none will be printed on the invoice. Ask them to add it before you issue, if they need it on the invoice.',
};

export const INVOICE_STATUS_LABELS: Record<PlatformInvoiceStatus, string> = {
  draft: 'Draft',
  issued: 'Issued',
  discarded: 'Discarded',
};

export const PAYMENT_STATUS_LABELS: Record<PlatformPaymentStatus, string> = {
  unpaid: 'Unpaid',
  part_paid: 'Part paid',
  paid: 'Paid',
};

export const PAYMENT_STATUS_TONES: Record<PlatformPaymentStatus, BadgeTone> = {
  unpaid: 'warning',
  part_paid: 'primary',
  paid: 'success',
};

/** One word for where an invoice stands: its draft or discarded state, else how far it is paid. */
export function invoiceStanding(invoice: {
  status: PlatformInvoiceStatus;
  paymentStatus: PlatformPaymentStatus;
}): { label: string; tone: BadgeTone } {
  if (invoice.status === 'issued') {
    return {
      label: PAYMENT_STATUS_LABELS[invoice.paymentStatus],
      tone: PAYMENT_STATUS_TONES[invoice.paymentStatus],
    };
  }
  return {
    label: INVOICE_STATUS_LABELS[invoice.status],
    tone: invoice.status === 'draft' ? 'neutral' : 'danger',
  };
}
