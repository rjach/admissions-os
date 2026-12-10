import { ImageResponse } from 'next/og';
import { HILLS_PATHS } from '@/components/home/sketches';
import { pageByOgKey, SITE_PAGES, ogKey } from '@/content/pages';
import { SITE_NAME } from '@/content/site';

/*
 * The Open Graph image for each registered page: a sheet of paper on the desk, taped at the top,
 * like the site. The image renderer lays out with style objects; this file is the one place they
 * are allowed, because it draws a PNG, not a page.
 */

const SIZE = { width: 1200, height: 630 };
const DESK = '#e9eaee';
const PAPER = '#ffffff';
const INK = '#17181b';
const MUTED = '#666a73';
const PEN = '#4f46d8';
const TAPE = 'rgba(236, 219, 150, 0.82)';
const LONG_TITLE = 40;

/** The pen line under the section name. It wobbles on purpose. */
function PenUnderline() {
  return (
    <svg width="220" height="14" viewBox="0 0 220 14">
      <path
        d="M3 7.5C34 3.6 68 10 110 6.4c32-2.8 70-3.8 107-.5"
        fill="none"
        stroke={PEN}
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** The hills behind Kathmandu, in pen. A tick here could read as a claim about the page. */
function PenHills() {
  return (
    <svg width="148" height="60" viewBox="0 0 74 30">
      {HILLS_PATHS.map((d) => (
        <path
          key={d}
          d={d}
          fill="none"
          stroke={PEN}
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}

function Mark() {
  return (
    <svg width="44" height="44" viewBox="0 0 32 32">
      <rect width="32" height="32" rx="8.5" fill={PEN} />
      <circle cx="14" cy="18.5" r="5.2" fill="none" stroke={PAPER} strokeWidth="2.6" />
      <path d="M19.2 24V13.5" stroke={PAPER} strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="23.5" cy="9" r="2.1" fill={PAPER} />
    </svg>
  );
}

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
        alignItems: 'center',
        justifyContent: 'center',
        background: DESK,
        color: INK,
      }}
    >
      <div
        style={{
          position: 'relative',
          width: 1072,
          height: 498,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '54px 68px 50px',
          borderRadius: 6,
          background: PAPER,
          boxShadow: '0 2px 2px rgba(23, 24, 27, 0.08), 16px 30px 48px rgba(23, 24, 27, 0.16)',
          transform: 'rotate(-1.2deg)',
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: -20,
            left: 132,
            width: 168,
            height: 42,
            background: TAPE,
            transform: 'rotate(-3.5deg)',
          }}
        />
        <div style={{ position: 'absolute', top: 44, right: 60, display: 'flex' }}>
          <PenHills />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div
            style={{
              display: 'flex',
              fontSize: 25,
              letterSpacing: 4,
              textTransform: 'uppercase',
              color: PEN,
            }}
          >
            {page.section}
          </div>
          <PenUnderline />
        </div>
        <div
          style={{
            display: 'flex',
            fontSize: page.title.length > LONG_TITLE ? 60 : 72,
            lineHeight: 1.06,
            letterSpacing: -2,
            maxWidth: 900,
          }}
        >
          {page.title}
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 26,
            color: MUTED,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, color: INK }}>
            <Mark />
            <span>{SITE_NAME}</span>
          </div>
          <span>The office system for study-abroad consultancies</span>
        </div>
      </div>
    </div>,
    { ...SIZE, headers: { 'Cache-Control': 'public, max-age=86400' } },
  );
}
