import { type MetadataRoute } from 'next';
import { connection } from 'next/server';
import { SITE_PAGES } from '@/content/pages';
import { absoluteUrl } from '@/lib/metadata';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  return SITE_PAGES.map((page) => ({
    url: absoluteUrl(page.path === '/' ? '/' : page.path),
  }));
}
