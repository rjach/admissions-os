/**
 * Official pages for `/tools/quick-links` (docs/13-tools-hub.md). Links only:
 * we never sign in, send or read anything on these sites. Each address
 * answered on LINKS_CHECKED_ON; check again when you change one.
 */
export const LINKS_CHECKED_ON = '2026-12-11';

export interface OfficialLink {
  name: string;
  description: string;
  url: string;
}

export const NOC_PORTAL: OfficialLink = {
  name: 'NOC portal',
  description: 'Apply for a No Objection Certificate.',
  url: 'https://noc.moest.gov.np/',
};

export const VISA_FEES_PAGE: OfficialLink = {
  name: 'Visa fees and charges',
  description: 'Current visa application charges from Home Affairs.',
  url: 'https://immi.homeaffairs.gov.au/visas/getting-a-visa/fees-and-charges',
};

export const LINK_GROUPS: readonly { country: string; links: readonly OfficialLink[] }[] = [
  {
    country: 'Australia',
    links: [
      {
        name: 'Student visa (subclass 500)',
        description: 'The Home Affairs page for the student visa.',
        url: 'https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/student-500',
      },
      {
        name: 'ImmiAccount',
        description: 'Sign in to lodge and manage applications.',
        url: 'https://online.immi.gov.au/lusc/login',
      },
      {
        name: 'VEVO',
        description: 'Check the conditions on a visa.',
        url: 'https://online.immi.gov.au/evo/firstParty',
      },
      {
        name: 'CRICOS register',
        description: 'Registered providers and courses.',
        url: 'https://cricos.education.gov.au/',
      },
      VISA_FEES_PAGE,
      {
        name: 'Visa processing times',
        description: 'Published processing times from Home Affairs.',
        url: 'https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-processing-times',
      },
      {
        name: 'English language requirements',
        description: 'Home Affairs guidance on English tests.',
        url: 'https://immi.homeaffairs.gov.au/help-support/meeting-our-requirements/english-language',
      },
      {
        name: 'Home Affairs forms',
        description: 'Departmental forms.',
        url: 'https://immi.homeaffairs.gov.au/help-support/departmental-forms',
      },
    ],
  },
  {
    country: 'Nepal',
    links: [
      NOC_PORTAL,
      {
        name: 'Ministry of Education',
        description: 'The ministry’s website.',
        url: 'https://moest.gov.np/',
      },
      {
        name: 'Renewed education consultancies list',
        description: 'The ministry’s published 2082/83 renewal notice; check newer notices too.',
        url: 'https://moest.gov.np/content/13606/a-w-notice-regarding-publication-of-list-of-educational/',
      },
      {
        name: 'Nepal Gazette',
        description: 'Department of Printing index of published Gazette issues.',
        url: 'https://www.dop.gov.np/pages/nepal-gazette-collection-main-table-of-contents-book/',
      },
      {
        name: 'Nepal Rastra Bank exchange rates',
        description: 'Official foreign exchange rates.',
        url: 'https://www.nrb.org.np/forex/',
      },
    ],
  },
];
