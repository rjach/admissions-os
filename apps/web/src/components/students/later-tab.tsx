import { ComingLaterState } from '@/components/states';

/**
 * Tabs of the student record that later parts of Release 1 fill
 * (.rstack/plans/release-1.md): Documents in area 2, Applications in area 4,
 * Visa in area 5, Money in area 6, Messages in area 9. Each says what it will
 * hold, so nobody mistakes it for an empty record.
 */
const LATER_TABS = {
  documents: {
    title: 'Documents are added in a later update',
    description:
      'This tab will hold the checklist from the country pack, the student’s uploads, and the review and approval of each document.',
  },
  applications: {
    title: 'Applications are added in a later update',
    description:
      'This tab will hold each application to a provider, its stage, the provider’s requests and the application pack.',
  },
  visa: {
    title: 'Visa work is added in a later update',
    description:
      'This tab will hold the visa checklist from the country pack, the funds worksheet and the key dates.',
  },
  money: {
    title: 'Fees are added in a later update',
    description:
      'This tab will hold the student’s fee schedule, invoices, receipts and refunds, all paid by bank into your account.',
  },
  messages: {
    title: 'Messages are added in a later update',
    description:
      'This tab will hold the WhatsApp conversation with the student from the shared inbox.',
  },
} as const;

export type LaterTab = keyof typeof LATER_TABS;

export function LaterTabState({ tab }: { tab: LaterTab }) {
  return <ComingLaterState {...LATER_TABS[tab]} />;
}
