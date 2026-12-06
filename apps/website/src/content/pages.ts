import { ARTICLES } from './articles';
import { LEGAL_DOCUMENTS } from './legal';
import { PRODUCT_MODULES } from './products';
import { TOOLS } from './tools';

/**
 * Every indexable page, in one place. Metadata, canonical URLs, the sitemap and the
 * Open Graph images all read from here, so a page cannot be missing from one of them.
 */
export interface SitePage {
  path: string;
  /** Under 60 characters (marketing/04-seo-and-content.md). */
  title: string;
  description: string;
  /** The short label on the Open Graph image. */
  section: string;
}

const STATIC_PAGES: SitePage[] = [
  {
    path: '/',
    title: 'Admissions OS: the office system for consultancies',
    description:
      'Every file checked. Every rule met. Every commission claimed. The office system for study-abroad consultancies, built in Kathmandu.',
    section: 'Admissions OS',
  },
  {
    path: '/product',
    title: 'Product',
    description:
      'Document checks, compliance, a shared inbox, a student portal and commission tracking, in one system for your office.',
    section: 'Product',
  },
  {
    path: '/for/nepal',
    title: 'For consultancies in Nepal',
    description:
      'The deposit, the refusals and the reports. How Admissions OS helps a licensed consultancy in Nepal keep clean files and a compliant office.',
    section: 'For Nepal',
  },
  {
    path: '/for/sub-agent-networks',
    title: 'For sub-agent networks',
    description:
      'Clean files from every sub-agent, and the records providers now ask for. For Australian master agents and agent networks.',
    section: 'For networks',
  },
  {
    path: '/pricing',
    title: 'Pricing',
    description:
      'Per office, in rupees or US dollars. Never per visa or per outcome. Draft prices for Office, Growth and Network.',
    section: 'Pricing',
  },
  {
    path: '/security',
    title: 'Security and data handling',
    description:
      'How Admissions OS keeps each consultancy’s student data separate, encrypted and logged, and how to report a vulnerability.',
    section: 'Security',
  },
  {
    path: '/compliance/nepal-2083',
    title: 'Nepal’s 2083 consultancy regulations',
    description:
      'What the 2083 regulations ask a licensed consultancy to have ready, rule by rule, with sources, confidence and how Admissions OS handles each.',
    section: 'Compliance',
  },
  {
    path: '/tools',
    title: 'Free tools for consultancies and students',
    description:
      'A compliance self-check, an Australia funds calculator and more. They run in your browser and need no account.',
    section: 'Free tools',
  },
  {
    path: '/guides',
    title: 'Guides',
    description:
      'Sourced, dated guides to the rules that affect consultancies in the Nepal to Australia corridor.',
    section: 'Guides',
  },
  {
    path: '/blog',
    title: 'Blog',
    description: 'Notes from building Admissions OS.',
    section: 'Blog',
  },
  {
    path: '/customers',
    title: 'Customers',
    description:
      'Case studies will be published here with each customer’s permission and measured results.',
    section: 'Customers',
  },
  {
    path: '/demo',
    title: 'Book a demo',
    description:
      'Bring one student file and see what it finds. A 30-minute demo at your office in Kathmandu, or online.',
    section: 'Book a demo',
  },
  {
    path: '/legal',
    title: 'Legal documents',
    description:
      'Terms, privacy, data processing, subprocessors, acceptable use and AI use. Drafts pending review by counsel.',
    section: 'Legal',
  },
  {
    path: '/legal/subprocessors',
    title: 'Subprocessors',
    description:
      'The services that receive data from Admissions OS, what each receives and where it is processed.',
    section: 'Legal',
  },
  {
    path: '/status',
    title: 'Status',
    description: 'Where service status will be published.',
    section: 'Status',
  },
  {
    path: '/changelog',
    title: 'Changelog',
    description: 'What has shipped in Admissions OS, newest first.',
    section: 'Changelog',
  },
];

function productPages(): SitePage[] {
  return PRODUCT_MODULES.map((productModule) => ({
    path: `/product/${productModule.slug}`,
    title: productModule.name,
    description: productModule.summary,
    section: 'Product',
  }));
}

function legalPages(): SitePage[] {
  return LEGAL_DOCUMENTS.map((document) => ({
    path: `/legal/${document.slug}`,
    title: document.title,
    description: `${document.summary} Draft pending review by counsel.`,
    section: 'Legal',
  }));
}

function toolPages(): SitePage[] {
  return TOOLS.filter((tool) => tool.available).map((tool) => ({
    path: `/tools/${tool.slug}`,
    title: tool.name,
    description: tool.summary,
    section: 'Free tool',
  }));
}

function articlePages(): SitePage[] {
  return ARTICLES.map((article) => ({
    path: `/${article.kind === 'guide' ? 'guides' : 'blog'}/${article.slug}`,
    title: article.title,
    description: article.description,
    section: article.kind === 'guide' ? 'Guide' : 'Blog',
  }));
}

export const SITE_PAGES: SitePage[] = [
  ...STATIC_PAGES,
  ...productPages(),
  ...legalPages(),
  ...toolPages(),
  ...articlePages(),
];

/**
 * @param path - the page path, for example "/pricing"
 * @returns the page
 * @throws when the path is not registered, so a new page cannot ship without metadata
 */
export function sitePage(path: string): SitePage {
  const page = SITE_PAGES.find((candidate) => candidate.path === path);
  if (!page) throw new Error(`No site page registered for ${path}`);
  return page;
}

/** The Open Graph image key for a path: "/" is "home", "/for/nepal" is "for--nepal". */
export function ogKey(path: string): string {
  return path === '/' ? 'home' : path.slice(1).replaceAll('/', '--');
}

/** @returns the page for an Open Graph key, or undefined */
export function pageByOgKey(key: string): SitePage | undefined {
  return SITE_PAGES.find((page) => ogKey(page.path) === key);
}
