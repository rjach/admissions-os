export const SITE_NAME = 'Admissions OS';

export const TAGLINE = 'Every file checked. Every rule met. Every commission claimed.';

/** marketing/01-positioning-and-messaging.md, boilerplate. */
export const BOILERPLATE =
  'Admissions OS is the office system for study-abroad consultancies. It collects and checks student documents, keeps licence and reporting records in order, and tracks the commission each institution owes. Built in Kathmandu for the Nepal to Australia corridor first.';

/** Said wherever the product is described, until it is in customers' hands. */
export const BUILD_STATUS =
  'Admissions OS is in development. We are looking for a small group of founding partners in Kathmandu to shape the first release.';

export interface NavLink {
  href: string;
  label: string;
}

export const PRIMARY_NAV: NavLink[] = [
  { href: '/product', label: 'Product' },
  { href: '/compliance/nepal-2083', label: 'Compliance (2083)' },
  { href: '/tools', label: 'Tools' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/security', label: 'Security' },
];

export const FOOTER_NAV: { heading: string; links: NavLink[] }[] = [
  {
    heading: 'Product',
    links: [
      { href: '/product/inbox', label: 'Inbox' },
      { href: '/product/document-checks', label: 'Document checks' },
      { href: '/product/compliance', label: 'Compliance' },
      { href: '/product/commissions', label: 'Commissions' },
      { href: '/product/student-portal', label: 'Student portal' },
      { href: '/pricing', label: 'Pricing' },
    ],
  },
  {
    heading: 'For',
    links: [
      { href: '/for/nepal', label: 'Consultancies in Nepal' },
      { href: '/for/sub-agent-networks', label: 'Sub-agent networks' },
      { href: '/customers', label: 'Customers' },
      { href: '/demo', label: 'Book a demo' },
    ],
  },
  {
    heading: 'Resources',
    links: [
      { href: '/compliance/nepal-2083', label: 'The 2083 rules' },
      { href: '/tools', label: 'Free tools' },
      { href: '/guides', label: 'Guides' },
      { href: '/blog', label: 'Blog' },
      { href: '/changelog', label: 'Changelog' },
      { href: '/status', label: 'Status' },
    ],
  },
  {
    heading: 'Trust',
    links: [
      { href: '/security', label: 'Security' },
      { href: '/legal/terms', label: 'Terms' },
      { href: '/legal/privacy', label: 'Privacy' },
      { href: '/legal/ai-use', label: 'AI use' },
      { href: '/legal/subprocessors', label: 'Subprocessors' },
      { href: '/legal', label: 'All legal documents' },
    ],
  },
];
