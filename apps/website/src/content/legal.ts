/**
 * Legal pages. Every one is a draft written from docs/09-compliance-and-legal.md and
 * docs/vendors.md, pending review by counsel. None is in force.
 */

export interface LegalSection {
  heading: string;
  paragraphs?: string[];
  items?: string[];
}

export interface LegalDocument {
  slug: string;
  title: string;
  summary: string;
  sections: LegalSection[];
}

export const LEGAL_DRAFT_NOTICE =
  'Draft pending review by counsel. This document is not in force and is not an offer. It sets out what the final document will cover, so you can see our intentions before you sign anything.';

export const LEGAL_LAST_EDITED = '2026-12-06';

export const LEGAL_DOCUMENTS: LegalDocument[] = [
  {
    slug: 'terms',
    title: 'Terms of service',
    summary: 'What we provide, what we do not, and how the service starts and ends.',
    sections: [
      {
        heading: 'Who the service is for',
        paragraphs: [
          'Admissions OS is software for education consultancies and agent networks. It is sold to businesses, not to students. We are not an education agent, a migration agent or a visa service.',
          'The contracting company, its registered address and its tax details will be named here once confirmed.',
        ],
      },
      {
        heading: 'What the service does',
        items: [
          'Stores and organises your students’ records and documents on your instructions.',
          'Shows checklists built from country rules, with their sources and review dates.',
          'Shows findings about documents, such as values that differ between two documents.',
          'Keeps records you need for your regulator, and builds reports from them for you to review.',
        ],
      },
      {
        heading: 'Findings are aids, not verification',
        paragraphs: [
          'Findings help your staff review a file. They do not verify that a document is authentic, and they are not a decision about any student. A named person in your organisation decides what to do with each finding.',
        ],
      },
      {
        heading: 'No immigration advice',
        paragraphs: [
          'The service does not give immigration advice, predict visa outcomes or tell anyone what to say to get a visa. Requirements are shown as published by the relevant authority, with their sources.',
        ],
      },
      {
        heading: 'Your responsibilities',
        items: [
          'Use the service in line with the acceptable use policy.',
          'Collect your students’ consent through the service before processing their data.',
          'Keep sign-in details private, and keep two-factor sign-in on for every staff member.',
        ],
      },
      {
        heading: 'Fees, ending the service and your data',
        paragraphs: [
          'Fees are per office, as set out in your order. They are never tied to visa or enrolment outcomes.',
          'When the service ends, you can export everything. We then delete your data on the schedule set out in the contract.',
        ],
      },
      {
        heading: 'Still to be settled with counsel',
        items: [
          'The limit of our liability.',
          'Governing law and where disputes are heard.',
          'Notice periods for termination and for changes to these terms.',
        ],
      },
    ],
  },
  {
    slug: 'privacy',
    title: 'Privacy policy',
    summary: 'What we collect, why, where it goes and the rights you have.',
    sections: [
      {
        heading: 'Two roles',
        paragraphs: [
          'For student data held in Admissions OS, the consultancy decides why and how it is used, and we process it on their instructions. For staff accounts, billing and visitors to this website, we decide, and this policy applies directly.',
        ],
      },
      {
        heading: 'This website',
        items: [
          'It sets no cookies and loads no analytics, advertising or third-party scripts.',
          'If you switch between the light and dark theme, your browser remembers the choice. It is not sent to us.',
          'Fonts and images are served from this site.',
          'Tools on this site run in your browser. What you type into a tool is not sent to us.',
          'If you ask for a demo, we receive the details you enter by email. The website does not store them in a database.',
          'To slow down automated abuse of the demo form, the server keeps a count of recent requests per network address in memory for up to 10 minutes. It is not written to disk.',
        ],
      },
      {
        heading: 'Student data in the product',
        paragraphs: [
          'Students consent before any processing, in Nepali or English. Sending data outside Nepal has its own, separate consent. Each consultancy’s data is kept apart from every other consultancy’s.',
          'We do not make automated decisions about students. We do not use customer data to train AI models.',
        ],
      },
      {
        heading: 'Who else receives data',
        paragraphs: [
          'The services we use, and what each receives, are listed on the subprocessors page. Each must have a data processing agreement before customer data reaches it.',
        ],
      },
      {
        heading: 'Your rights',
        paragraphs: [
          'You can ask to see, correct, export or delete your data. Students can do this from their portal page, or through their consultancy.',
          'The privacy contact address will be published here before launch.',
        ],
      },
      {
        heading: 'Still to be settled with counsel',
        items: [
          'The exact wording required by Nepal’s Privacy Act and Regulation, and by Australia’s Privacy Act.',
          'Retention periods for each kind of record.',
          'How we notify customers and authorities of a data breach in each country.',
        ],
      },
    ],
  },
  {
    slug: 'dpa',
    title: 'Data processing agreement',
    summary: 'The terms under which we process student data for a consultancy.',
    sections: [
      {
        heading: 'What it will cover',
        items: [
          'We process student data only on the consultancy’s documented instructions.',
          'Everyone who can reach the data is bound by confidentiality.',
          'The security measures we maintain, described on the security page.',
          'The subprocessors we use, with notice before we add one.',
          'Terms for data processed outside Nepal.',
          'How quickly we tell the consultancy about a breach.',
          'Deleting or returning all data when the service ends.',
          'The consultancy’s right to check that we keep these terms.',
        ],
      },
      {
        heading: 'Support access',
        paragraphs: [
          'Our staff have no standing access to student data. Support access needs the consultancy’s approval, is limited in time, and appears in the consultancy’s own audit log.',
        ],
      },
    ],
  },
  {
    slug: 'acceptable-use',
    title: 'Acceptable use policy',
    summary: 'What the service must never be used for.',
    sections: [
      {
        heading: 'You must not use the service to',
        items: [
          'Create, alter or submit a false document, or help anyone else do so.',
          'Give false or misleading information to a student, an institution or a government.',
          'Promise visa or admission outcomes to anyone.',
          'Send unsolicited bulk messages.',
          'Share, sell or pool student data with another organisation.',
          'Try to reach another customer’s data, or test our security without following our disclosure policy.',
        ],
      },
      {
        heading: 'What happens if it is broken',
        paragraphs: [
          'Using the service to create or submit false documents ends the account. Our rights and duties when we suspect misuse will be set out here after review by counsel.',
        ],
      },
    ],
  },
  {
    slug: 'ai-use',
    title: 'AI use statement',
    summary: 'Where Admissions OS uses AI, and the limits we hold it to.',
    sections: [
      {
        heading: 'Where AI is used',
        items: [
          'Reading documents: the type of document and the details on it, with the page they came from.',
          'Drafting reply suggestions in the inbox, which a person edits and sends.',
          'Later: reading institutions’ remittance advice to propose matches to commission claims.',
        ],
      },
      {
        heading: 'People decide',
        paragraphs: [
          'AI output is a finding or a suggestion, always marked as AI-produced. Nothing is sent, submitted, approved or rejected without a named person. Comparisons between documents are ordinary, tested rules wherever possible, so they can be explained.',
        ],
      },
      {
        heading: 'What AI never does here',
        items: [
          'Predict a visa outcome, score a student or rank students by their prospects.',
          'Write a student’s statement, SOP or sponsor letter.',
          'Say that a document or a person is fake or fraudulent.',
          'Give advice on what to say or submit to get a visa.',
          'Send a message or change a record on its own.',
        ],
      },
      {
        heading: 'Your data and the model',
        paragraphs: [
          'Customer data is never used to train or fine-tune a model. Each request sends only the fields that feature needs, for one student in one consultancy. Every AI feature has a switch to turn it off for a consultancy, and works by hand when AI is unavailable.',
        ],
      },
    ],
  },
];

export interface Subprocessor {
  name: string;
  purpose: string;
  data: string;
  region: string;
  status: string;
}

/** From docs/vendors.md, last updated 9 December 2026. */
export const SUBPROCESSORS: Subprocessor[] = [
  {
    name: 'Cloudinary',
    purpose: 'Storage of student document files',
    data: 'Document files, stored under keys that contain only IDs',
    region: 'To be confirmed',
    status: 'Chosen; data processing agreement pending',
  },
  {
    name: 'PostHog',
    purpose: 'Error tracking, server side only',
    data: 'Scrubbed error reports: error type, code and stack frames. No personal data',
    region: 'European Union',
    status: 'Chosen; off until configured; data processing agreement pending',
  },
  {
    name: 'Resend',
    purpose: 'Email: staff invitations, sign-in alerts, and demo requests from this website',
    data: 'Staff email addresses and invite links; the details entered in a demo request',
    region: 'To be confirmed',
    status: 'Chosen; data processing agreement pending',
  },
  {
    name: 'Anthropic',
    purpose: 'AI features: reading documents and drafting suggestions',
    data: 'Only the fields a registered AI feature needs. For WhatsApp reply drafts and summaries, the latest messages of one conversation, with long numbers removed',
    region: 'To be confirmed',
    status: 'Chosen; not used with customer data until approved',
  },
  {
    name: 'Meta (WhatsApp Business Platform)',
    purpose: 'Sending and receiving WhatsApp messages on a consultancy’s own number',
    data: 'Contact phone numbers, WhatsApp profile names, message text and delivery states',
    region: 'Not yet confirmed',
    status: 'Built and tested against a stand-in only; data processing terms and approval pending',
  },
  {
    name: 'Database host',
    purpose: 'The database',
    data: 'All records held in the product',
    region: 'To be confirmed',
    status: 'Not yet chosen',
  },
];

export const SUBPROCESSORS_NOTE =
  'Have I Been Pwned is also called when a new password is set. It receives only the first five characters of a hash of the password, so it is not listed as a subprocessor.';

/** @returns the document, or undefined for an unknown slug */
export function legalBySlug(slug: string): LegalDocument | undefined {
  return LEGAL_DOCUMENTS.find((document) => document.slug === slug);
}
