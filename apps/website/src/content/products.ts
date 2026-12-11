/**
 * One entry per module page (docs/02-product-map.md section D). Copy follows
 * marketing/01-positioning-and-messaging.md and .claude/rules/claims-and-wording.md.
 * Release tags come from docs/02-product-map.md and docs/10-roadmap.md. The website never names a
 * release: a module that is not in the first release is shown as coming soon.
 */

export type ProductRelease = 'first' | 'later';

export interface ProductModule {
  slug: string;
  name: string;
  /** One line for cards and the page description. */
  summary: string;
  headline: string;
  problem: string;
  release: ProductRelease;
  /** The plan the module first appears in (marketing/02-pricing.md). */
  plan: 'Office' | 'Growth';
  does: { title: string; text: string }[];
  example?: { label: string; text: string };
  wontDo: string[];
  forWhom: string;
}

/** The only stage the website shows, on modules that are not in the first release. */
export const COMING_SOON = 'Coming soon';

export const PRODUCT_MODULES: ProductModule[] = [
  {
    slug: 'document-checks',
    name: 'Document checks',
    summary:
      'Reads each document as it arrives and lists what is missing and what does not match, before the file leaves your office.',
    headline: 'Find the mismatch before the university or the embassy does.',
    problem:
      'Nepal is at Australia’s highest evidence level. A date of birth that differs between two documents, or a missing translation, is usually found by someone outside your office, after the file has left it.',
    release: 'first',
    plan: 'Office',
    does: [
      {
        title: 'A checklist for each student',
        text: 'Built from the student’s situation and the country rules for Nepal and Australia. Each item says which rule asks for it and where the rule comes from.',
      },
      {
        title: 'Details read from each document',
        text: 'Names, dates, numbers and amounts are read from the uploaded file, with the page they came from, so your officer can check them at a glance.',
      },
      {
        title: 'Mismatches in plain words',
        text: 'The same person, date or amount compared across every document in the file. Each finding names the two documents and the two values.',
      },
      {
        title: 'Your officer decides',
        text: 'Every finding is resolved by a named person: accepted with a note, or returned to the student with a reason. Nothing is approved on its own.',
      },
      {
        title: 'The file you approved is the file you sent',
        text: 'Each file is fingerprinted when it arrives, so a document approved on Monday is provably the one sent on Tuesday.',
      },
    ],
    example: {
      label: 'A finding, as your officer sees it',
      text: 'Date of birth differs. Citizenship certificate: 12 Shrawan 2059 BS (28 July 2002). Passport: 1 August 2002.',
    },
    wontDo: [
      'It does not decide whether a document is real. It shows what differs; your staff decide.',
      'It does not edit, retype or “clean up” any document.',
      'It does not predict a visa outcome or score a student.',
    ],
    forWhom: 'Documentation officers and the owners who answer for their files.',
  },
  {
    slug: 'compliance',
    name: 'Compliance',
    summary:
      'Agreements, receipts, counsellor records, grievances and the quarterly report, ready when the ministry asks.',
    headline: 'When the ministry calls, open one screen.',
    problem:
      'The 2083 regulations ask each office for a licence, a deposit, a signed agreement with every student, a receipt for every payment and regular reports. Most offices keep these in folders, inboxes and memory.',
    release: 'first',
    plan: 'Office',
    does: [
      {
        title: 'Licence and deposit register',
        text: 'Each office’s licence, deposit and premises documents, with reminders from 90 days before renewal.',
      },
      {
        title: 'Agreement before any work',
        text: 'A student’s application cannot move forward until their agreement is signed. The signed copy is kept with a timestamp.',
      },
      {
        title: 'A receipt for every payment',
        text: 'Numbered receipts and VAT invoices for every fee, paid by bank or digital channel. There is no cash option.',
      },
      {
        title: 'Counsellor register',
        text: 'Each counsellor’s degree and training certificate. You are warned when someone without records is given students.',
      },
      {
        title: 'Grievance register',
        text: 'Complaints from students, who owns each one, the steps taken and how it was resolved.',
      },
      {
        title: 'The quarterly report',
        text: 'Built from what is already recorded: students sent, fees paid to institutions, income received and outstanding.',
      },
    ],
    example: {
      label: 'What the owner sees',
      text: 'Licence renewal for the Putalisadak branch is due in 62 days. 3 students have no signed agreement. The quarterly report is ready to review.',
    },
    wontDo: [
      'It is not approved, certified or endorsed by the ministry. No software is.',
      'It does not file reports for you. A person reviews and submits them.',
      'It does not replace your lawyer or your accountant.',
    ],
    forWhom: 'Owners, branch managers and compliance officers.',
  },
  {
    slug: 'inbox',
    name: 'Inbox',
    summary:
      'WhatsApp on the office number, shared by the team, with history that stays when a counsellor leaves.',
    headline: 'The office keeps the conversation.',
    problem:
      'Most enquiries arrive on a counsellor’s personal WhatsApp. When that counsellor leaves, the chats and the relationships leave too.',
    release: 'first',
    plan: 'Office',
    does: [
      {
        title: 'One inbox on the office number',
        text: 'Messages to the office number appear for the whole team, with who is handling each one.',
      },
      {
        title: 'Staff keep the phone app',
        text: 'Counsellors keep replying from WhatsApp on their phones. The conversation also appears in the office inbox.',
      },
      {
        title: 'Notes and templates',
        text: 'Internal notes the student never sees, and approved message templates for the things you say every day.',
      },
      {
        title: 'Suggested replies, sent by a person',
        text: 'A draft reply based on your own fee schedule and the country rules, marked as a suggestion. A counsellor edits and sends it.',
      },
      {
        title: 'Documents by secure link, not by chat',
        text: 'One button sends the student a private upload link, so passports and bank statements do not sit in chat history.',
      },
    ],
    wontDo: [
      'It never sends a message on its own.',
      'It does not send bulk messages to people who have not asked to hear from you.',
      'It does not answer questions about a student’s visa chances.',
    ],
    forWhom: 'Counsellors, and the owners who want the office to keep its relationships.',
  },
  {
    slug: 'student-portal',
    name: 'Student portal',
    summary:
      'A phone-friendly page for each student: what to bring, what is missing, what was signed and paid, and where the application stands.',
    headline: 'Parents stop calling to ask where things are.',
    problem:
      'Students and parents call every day because they cannot see what is happening, and many worry about being cheated.',
    release: 'first',
    plan: 'Office',
    does: [
      {
        title: 'Invite and consent',
        text: 'The student opens a link, confirms with a one-time code and reads in plain words how their data is used. Sending data abroad has its own consent.',
      },
      {
        title: 'Upload from the phone',
        text: 'A checklist with the status of each document, camera upload, and a reason whenever something is returned.',
      },
      {
        title: 'Agreement and receipts',
        text: 'The student reads and signs your agreement, and sees every invoice and receipt. They pay your bank; we never take payments.',
      },
      {
        title: 'Status and help',
        text: 'Where each application and visa step stands, a way to message the counsellor, and a way to raise a complaint.',
      },
      {
        title: 'Their own data',
        text: 'The student can see their data, download it and ask for it to be corrected or deleted.',
      },
    ],
    wontDo: [
      'It does not write any part of a student’s statement. Their answers must be their own words.',
      'It does not take card payments from students.',
      'It does not need an app install.',
    ],
    forWhom: 'Students and their parents, and the counsellors who answer their questions.',
  },
  {
    slug: 'commissions',
    name: 'Commissions',
    summary:
      'A line for every enrolled student, a claim in each institution’s format, and a list of what was paid short or not at all.',
    headline: 'Know which institution still owes you, and for whom.',
    problem:
      'Students defer, withdraw or change course and nobody updates the claim. Continuing-year instalments are forgotten. Short payments go unnoticed.',
    release: 'later',
    plan: 'Growth',
    does: [
      {
        title: 'A line from the day the offer is accepted',
        text: 'Every enrolled student has a commission line: expected, claimable, claimed, received, overdue or disputed.',
      },
      {
        title: 'Claims in each institution’s format',
        text: 'Students, tuition base, rate and tax, laid out the way each institution asks for them.',
      },
      {
        title: 'Payments matched to claims',
        text: 'Bank credits matched to claim lines, with short payments and unclaimed students listed every month.',
      },
      {
        title: 'The onshore transfer rule',
        text: 'A student who transferred onshore after the cut-off date is marked as not payable, with the rule shown, so no claim goes out that should not.',
      },
      {
        title: 'Sub-agent splits',
        text: 'Each sub-agent’s share, statements and payouts.',
      },
    ],
    example: {
      label: 'The monthly list',
      text: 'Students with a confirmation of enrolment and no claim.',
    },
    wontDo: [
      'We never take a share of commission. Pricing is per office, never per outcome.',
      'It does not send claims on its own. Finance reviews and sends them.',
    ],
    forWhom: 'Owners and finance staff in offices that live on commission.',
  },
];

/** @returns the module, or undefined for an unknown slug */
export function productBySlug(slug: string): ProductModule | undefined {
  return PRODUCT_MODULES.find((productModule) => productModule.slug === slug);
}
