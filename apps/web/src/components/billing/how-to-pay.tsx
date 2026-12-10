import { Section } from '@aos/ui';
import { SupportContactLinks } from '@/components/support-contact';

/**
 * How the organisation pays Admissions OS and changes its plan. Billing is by
 * hand (founder, 10 December 2026): our VAT invoice in NPR, paid by bank
 * transfer and recorded by Admissions OS; plan changes through support.
 */
export function HowToPay() {
  return (
    <Section
      title="How to pay"
      description="Admissions OS bills by invoice. There is no card payment."
    >
      <div className="grid gap-2 p-4 text-[13px] leading-snug">
        <p>
          Pay each invoice by bank transfer, in NPR, to the bank account printed on the invoice.
          Admissions OS records the payment when it reaches our account, and the invoice below then
          shows it.
        </p>
        <p>
          To change your plan or ask about an invoice, contact Admissions OS support at{' '}
          <SupportContactLinks />.
        </p>
      </div>
    </Section>
  );
}
