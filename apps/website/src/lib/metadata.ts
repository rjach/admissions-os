import { type Metadata } from 'next';
import { websiteEnv } from '@/config/env';
import { ogKey, sitePage } from '@/content/pages';
import { SITE_NAME } from '@/content/site';

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;

/** @returns the absolute URL for a path on this site */
export function absoluteUrl(path: string): string {
  return `${websiteEnv().siteUrl}${path}`;
}

/**
 * Builds a page's metadata from the page registry: title, description, canonical URL and
 * Open Graph image.
 *
 * @param path - the registered page path
 * @throws when the path is not in the registry
 */
export function pageMetadata(path: string): Metadata {
  const page = sitePage(path);
  const url = absoluteUrl(path);
  const image = {
    url: absoluteUrl(`/og/${ogKey(path)}`),
    width: OG_WIDTH,
    height: OG_HEIGHT,
    alt: page.title,
  };
  return {
    title: path === '/' ? { absolute: page.title } : page.title,
    description: page.description,
    alternates: { canonical: url },
    openGraph: {
      type: 'website',
      siteName: SITE_NAME,
      locale: 'en_GB',
      title: page.title,
      description: page.description,
      url,
      images: [image],
    },
    twitter: {
      card: 'summary_large_image',
      title: page.title,
      description: page.description,
      images: [image.url],
    },
  };
}
