import { ImageResponse } from 'next/og';
import { pageByOgKey, SITE_PAGES, ogKey } from '@/content/pages';
import { SITE_NAME } from '@/content/site';

/*
 * The Open Graph image for each registered page. The image renderer lays out with style
 * objects; this file is the one place they are allowed, because it draws a PNG, not a page.
 */

const SIZE = { width: 1200, height: 630 };
const PAPER = '#f5f2ea';
const INK = '#1b1a17';
const MUTED = '#6b665d';
const ACCENT = '#b02e1c';
const RULE = '#e6e0d3';

export function generateStaticParams() {
  return SITE_PAGES.map((page) => ({ key: ogKey(page.path) }));
}

export const dynamicParams = false;

export async function GET(_request: Request, { params }: { params: Promise<{ key: string }> }) {
  const page = pageByOgKey((await params).key);
  if (!page) return new Response('Not found', { status: 404 });

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '72px 88px',
        background: PAPER,
        backgroundImage: `linear-gradient(to bottom, transparent 47px, ${RULE} 47px)`,
        backgroundSize: '100% 48px',
        color: INK,
        position: 'relative',
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: 56,
          top: 0,
          bottom: 0,
          width: 2,
          background: ACCENT,
          opacity: 0.5,
        }}
      />
      <div
        style={{
          display: 'flex',
          fontSize: 26,
          letterSpacing: 4,
          textTransform: 'uppercase',
          color: ACCENT,
        }}
      >
        {page.section}
      </div>
      <div
        style={{
          display: 'flex',
          fontSize: page.title.length > 40 ? 64 : 76,
          lineHeight: 1.05,
          letterSpacing: -1.5,
          maxWidth: 980,
        }}
      >
        {page.title}
      </div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 28,
          color: MUTED,
        }}
      >
        <span style={{ color: INK }}>{SITE_NAME}</span>
        <span>The office system for study-abroad consultancies</span>
      </div>
    </div>,
    { ...SIZE, headers: { 'Cache-Control': 'public, max-age=86400' } },
  );
}
