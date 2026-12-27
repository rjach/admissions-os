import { PAYMENT_CHANNELS, type PaymentChannel } from '@aos/shared';
import { DatePicker, Field, Input, Select, todayIso, type DatePreset } from '@aos/ui';
import { optionsOf } from '@/lib/labels';
import { PAYMENT_CHANNEL_LABELS } from '@/lib/fees-labels';

/** Bank and digital channels only. There is no cash option (`docs/09-compliance-and-legal.md`). */
const CHANNEL_OPTIONS = optionsOf(PAYMENT_CHANNELS, PAYMENT_CHANNEL_LABELS);

export const PAST_PRESETS: readonly DatePreset[] = [
  { label: 'Today', days: 0 },
  { label: 'Yesterday', days: -1 },
];

const REFERENCE_MAX_LENGTH = 100;

export interface PaymentDraft {
  channel: PaymentChannel | '';
  paidOn: string;
  reference: string;
}

export const EMPTY_PAYMENT: PaymentDraft = { channel: '', paidOn: '', reference: '' };

export interface PaymentErrors {
  channel?: string;
  paidOn?: string;
  reference?: string;
}

/**
 * What is missing from a payment's channel, date and reference.
 *
 * @param today - `YYYY-MM-DD`; a payment cannot be dated after it
 */
export function paymentErrorsOf(draft: PaymentDraft, today: string): PaymentErrors {
  const errors: PaymentErrors = {};
  if (!draft.channel) errors.channel = 'Choose how the money was paid.';
  if (!draft.paidOn || draft.paidOn > today) errors.paidOn = 'Choose the day the money was paid.';
  const reference = draft.reference.trim();
  if (!reference) errors.reference = 'Write the reference from the bank slip or the app.';
  else if (reference.length > REFERENCE_MAX_LENGTH) errors.reference = 'Keep the reference short.';
  return errors;
}

/** Channel, paid-on date and the bank or transaction reference, shared by receipts and refunds. */
export function PaymentFields({
  draft,
  errors,
  onChange,
  dateLabel,
}: {
  draft: PaymentDraft;
  errors: PaymentErrors;
  onChange: (next: Partial<PaymentDraft>) => void;
  dateLabel: string;
}) {
  return (
    <>
      <Field label="Channel" hint="Bank or digital channels only." error={errors.channel}>
        <Select<PaymentChannel>
          value={draft.channel}
          onChange={(channel) => onChange({ channel })}
          options={CHANNEL_OPTIONS}
          placeholder="Choose how it was paid"
        />
      </Field>
      <Field label={dateLabel} error={errors.paidOn}>
        <DatePicker
          value={draft.paidOn}
          onChange={(paidOn) => onChange({ paidOn })}
          max={todayIso()}
          presets={PAST_PRESETS}
        />
      </Field>
      <Field
        label="Bank or transaction reference"
        hint="As printed on the deposit slip or shown in the payment app."
        error={errors.reference}
      >
        <Input
          placeholder="Transaction or voucher number"
          autoComplete="off"
          spellCheck={false}
          value={draft.reference}
          onChange={(event) => onChange({ reference: event.target.value })}
        />
      </Field>
    </>
  );
}
