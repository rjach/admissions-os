/** The free tools (marketing/05-free-tools.md). Only tools that run in the browser are built. */

export interface ToolCard {
  slug: string;
  name: string;
  summary: string;
  audience: 'Owners' | 'Students and counsellors';
  /** Available tools have a page; the others say what is needed first. No dates are promised. */
  available: boolean;
  waitingOn?: string;
}

export const TOOLS: ToolCard[] = [
  {
    slug: 'compliance-self-check',
    name: '2083 compliance self-check',
    summary:
      '20 yes or no questions on the 2083 regulations. Get a list of gaps, each with what the rule asks for.',
    audience: 'Owners',
    available: true,
  },
  {
    slug: 'australia-funds-calculator',
    name: 'Australia funds calculator',
    summary:
      'Course fee, living costs from our Australia pack and travel, in AUD and in rupees at a rate you enter.',
    audience: 'Students and counsellors',
    available: true,
  },
  {
    slug: 'commission-leak-estimator',
    name: 'Commission at stake',
    summary:
      'From your own numbers: the commission at stake each year, and where money commonly goes unclaimed.',
    audience: 'Owners',
    available: true,
  },
  {
    slug: 'gs-answer-self-review',
    name: 'Genuine Student answer self-review',
    summary:
      'Count words against the limit and review your own answer with a checklist. Nothing is written for you, and nothing is sent.',
    audience: 'Students and counsellors',
    available: true,
  },
  {
    slug: 'consultancy-checklist',
    name: 'Is my consultancy doing it right?',
    summary:
      'What a licensed consultancy in Nepal must give you: licence number, written agreement, receipts and refund terms.',
    audience: 'Students and counsellors',
    available: true,
  },
  {
    slug: 'student-agreement-template',
    name: 'Student agreement template',
    summary: 'An agreement covering every item the regulations list, in English and Nepali.',
    audience: 'Owners',
    available: false,
    waitingOn:
      'Review of the template by a lawyer in Nepal, and the Nepali text by a native speaker.',
  },
  {
    slug: 'licence-renewal-countdown',
    name: 'Licence renewal countdown',
    summary: 'Enter your licence expiry date and see the renewal window and late-renewal deadline.',
    audience: 'Owners',
    available: false,
    waitingOn: 'The gazette text. Our sources disagree on how early renewal must start.',
  },
  {
    slug: 'document-checklist',
    name: 'Document checklist builder',
    summary:
      'A list of documents for a Nepal to Australia application, grouped by where to get each one.',
    audience: 'Students and counsellors',
    available: false,
    waitingOn: 'Review of the document list by two consultancies and a bank loan officer.',
  },
  {
    slug: 'bs-ad-date-converter',
    name: 'BS and AD date converter',
    summary: 'Convert dates and check that the date of birth agrees across your documents.',
    audience: 'Students and counsellors',
    available: false,
    waitingOn: 'A tested Bikram Sambat calendar table.',
  },
  {
    slug: 'noc-checklist',
    name: 'NOC checklist',
    summary: 'The documents and steps for a No Objection Certificate, with the official portal.',
    audience: 'Students and counsellors',
    available: false,
    waitingOn: 'The document list from a primary source.',
  },
  {
    slug: 'fee-schedule-builder',
    name: 'Fee schedule page builder',
    summary: 'Enter your services and fees and get a fee table to publish on your website.',
    audience: 'Owners',
    available: false,
    waitingOn: 'Confirmation of what the published schedule must contain.',
  },
  {
    slug: 'quarterly-report-worksheet',
    name: 'Quarterly report worksheet',
    summary: 'A worksheet with the fields the quarterly report needs.',
    audience: 'Owners',
    available: false,
    waitingOn: 'The ministry’s report form.',
  },
];
