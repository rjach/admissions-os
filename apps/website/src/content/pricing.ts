/**
 * Prices from marketing/02-pricing.md (status: proposal; NPR prices accepted by the founder on
 * 5 December 2026). Our own prices, not country figures. Amounts are minor units.
 */

export const PRICING_STATUS = {
  label: 'Current draft',
  text: 'These are our draft prices. The rupee prices were set on 5 December 2026 and have not yet been tested with customers. The dollar prices are a proposal. Founding partners and existing customers keep the price they signed for the term they signed.',
};

export interface Plan {
  name: 'Office' | 'Growth' | 'Network';
  for: string;
  nprMonthlyMinor: number;
  usdMonthlyMinor: number;
  usdNote?: string;
  includes: string[];
  featured?: boolean;
}

export const PLANS: Plan[] = [
  {
    name: 'Office',
    for: 'One office getting compliant and organised.',
    nprMonthlyMinor: 1_200_000,
    usdMonthlyMinor: 19_900,
    includes: [
      '6 staff seats',
      'Document checks for 40 new student files a month',
      'Checklists, application and visa boards',
      'Student portal',
      'Fees and receipts',
      'Compliance hub and quarterly report',
      'Shared WhatsApp inbox on one number',
    ],
  },
  {
    name: 'Growth',
    for: 'Offices that live on commission.',
    nprMonthlyMinor: 2_400_000,
    usdMonthlyMinor: 34_900,
    featured: true,
    includes: [
      'Everything in Office',
      '15 staff seats',
      '120 new student files a month',
      'Commission claims and reconciliation',
      'Sub-agent portal and statements',
      'Genuine Student workspace',
      'Owner dashboards and lead routing',
    ],
  },
  {
    name: 'Network',
    for: 'Head offices running branches and sub-agents.',
    nprMonthlyMinor: 4_500_000,
    usdMonthlyMinor: 49_900,
    usdNote: 'plus USD 49 per connected sub-agent office',
    includes: [
      'Everything in Growth',
      'Unlimited staff seats',
      '300 new student files a month',
      'Reporting across branches',
      'Approval chains',
      'Priority support and an onboarding visit',
    ],
  },
];

export const PRICING_EXTRAS = [
  'Annual payment: two months free.',
  'Extra student files: NPR 150 each beyond the plan.',
  'Extra WhatsApp numbers: NPR 2,000 each a month.',
  'WhatsApp message charges are paid by the consultancy to Meta directly.',
];

export const PRICING_NEVER = [
  'A share of commission, a fee per visa, or any price tied to an outcome.',
  'Charging students anything.',
  'Charging per seat. Seats are bundled so nobody shares a login.',
];

export const FOUNDING_PARTNER_OFFER = {
  title: 'Founding partners',
  text: 'For the first 10 consultancies in Nepal: 50% off for 12 months, then the list price locked for another 12. In return, a weekly 30-minute session, permission to measure before and after, and a named case study if the agreed measures are met.',
};

export const PILOT_TERMS =
  'No free trial: the product holds sensitive documents and needs onboarding. Instead, a 30-day paid pilot for one branch at the monthly price, refunded in full if the measure we agree at the start is not met.';

export const PRICING_FAQ = [
  {
    q: 'How do we pay in Nepal?',
    a: 'In rupees, by bank transfer, with a VAT invoice. Prices above are before VAT.',
  },
  {
    q: 'How do customers outside Nepal pay?',
    a: 'In US dollars, through our payment provider, once it has approved our account.',
  },
  {
    q: 'Why per office?',
    a: 'Owners already count cost per office, because the licence and deposit are per office. It is easy to budget and does not grow with your staff.',
  },
  {
    q: 'What counts as a new student file?',
    a: 'A student whose documents are checked for the first time that month. Files beyond the plan are charged at NPR 150 each.',
  },
  {
    q: 'What if we stop?',
    a: 'You export everything, and we delete your data on the schedule in the contract.',
  },
];
