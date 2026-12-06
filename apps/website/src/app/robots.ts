import { type MetadataRoute } from 'next';
import { connection } from 'next/server';
import { absoluteUrl } from '@/lib/metadata';

export default async function robots(): Promise<MetadataRoute.Robots> {
  // Read SITE_URL when served, not when built, so one image serves any domain.
  await connection();
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/', '/demo/sent'] }],
    sitemap: absoluteUrl('/sitemap.xml'),
  };
}
