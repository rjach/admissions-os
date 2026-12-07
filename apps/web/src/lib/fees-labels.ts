import {
  BASIS_POINTS_WHOLE,
  type InvoicePaymentStatus,
  type PaymentChannel,
  type ReceiptState,
  type RefundReason,
  type RefundStatus,
} from '@aos/shared';
import { parseMoneyToMinor } from './money';

/*
  How the fees area names codes on screen. Whole phrases, so each can be
  translated as one. There is no cash value: fees are received by bank or
  digital channel only (`docs/09-compliance-and-legal.md`).
*/

type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

export const FEE_CURRENCY_CODE = 'NPR';

export const PAYMENT_CHANNEL_LABELS: Record<PaymentChannel, string> = {
  bank_transfer: 'Bank transfer',
  bank_deposit: 'Bank deposit',
  cheque: 'Cheque',
  connect_ips: 'ConnectIPS',
  fonepay: 'Fonepay',
  esewa: 'eSewa',
  khalti: 'Khalti',
};

export const INVOICE_STATUS_LABELS: Record<InvoicePaymentStatus, string> = {
  unpaid: 'Unpaid',
  part_paid: 'Part paid',
  paid: 'Paid',
  void: 'Void',
};

export const INVOICE_STATUS_TONES: Record<InvoicePaymentStatus, BadgeTone> = {
  unpaid: 'warning',
  part_paid: 'primary',
  paid: 'success',
  void: 'neutral',
};

export const RECEIPT_STATE_LABELS: Record<ReceiptState, string> = {
  live: 'Live',
  void: 'Void',
};

export const REFUND_STATUS_LABELS: Record<RefundStatus, string> = {
  requested: 'Requested',
  approved: 'Approved',
  declined: 'Declined',
  paid: 'Paid',
};

export const REFUND_STATUS_TONES: Record<RefundStatus, BadgeTone> = {
  requested: 'warning',
  approved: 'primary',
  declined: 'neutral',
  paid: 'success',
};

export const REFUND_REASON_LABELS: Record<RefundReason, string> = {
  visa_refused: 'Visa refused',
  student_withdrew: 'Student withdrew',
  service_not_provided: 'Service not provided',
  overpayment: 'Overpayment',
  other: 'Other',
};

const PERCENT_DIGITS = 2;
const BASIS_POINTS_PER_PERCENT = 100;

/**
 * A share in basis points as a percent: 2500 is "25%", 1250 is "12.5%".
 *
 * @param basisPoints - 0 to 10000
 */
export function formatBasisPoints(basisPoints: number): string {
  const whole = Math.trunc(basisPoints / BASIS_POINTS_PER_PERCENT);
  const fraction = String(basisPoints % BASIS_POINTS_PER_PERCENT)
    .padStart(PERCENT_DIGITS, '0')
    .replace(/0+$/, '');
  return fraction ? `${String(whole)}.${fraction}%` : `${String(whole)}%`;
}

/**
 * A percent as a person types it ("25", "12.5") in basis points, the way it
 * is stored. A percent has the same shape as money with two decimals, so
 * the exact integer parser for money reads it.
 *
 * @returns The basis points, or null when the text is not a percent from 0 to 100
 */
export function parsePercentToBasisPoints(text: string): number | null {
  const parsed = parseMoneyToMinor(text.replace(/%\s*$/, ''));
  if (!parsed.ok || parsed.minor > BASIS_POINTS_WHOLE) return null;
  return parsed.minor;
}
