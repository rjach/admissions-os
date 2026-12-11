import { type ReactNode } from 'react';

/**
 * Pen marks. Everything here is drawn as if by hand: the paths wobble on purpose.
 * The shared filters lift the paper in the drawings off the desk.
 */

/** The shared SVG filters. Rendered once, in the root layout. */
export function InkDefs() {
  return (
    <svg className="ink-defs" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <filter id="paper-shadow" x="-12%" y="-10%" width="130%" height="132%">
          <feDropShadow className="fx-contact" dx="0" dy="1" stdDeviation="0.6" />
          <feDropShadow className="fx-cast" dx="4" dy="9" stdDeviation="7" />
        </filter>
        <filter id="soft-blur" x="-20%" y="-150%" width="140%" height="400%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
    </svg>
  );
}

/** Text with a pen underline beneath it. The line draws itself once. */
export function Underlined({ children }: { children: ReactNode }) {
  return (
    <span className="ink-wrap">
      {children}
      <svg
        className="ink ink-underline"
        viewBox="0 0 300 18"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path pathLength="1" d="M4 8.5C46 4.2 92 11.6 148 7.4c44-3.3 96-4.6 148-.6" />
        <path pathLength="1" d="M34 14.6c52-3.4 118-1.2 214-3.9" />
      </svg>
    </span>
  );
}

/** Text with a pen circle around it. */
export function Circled({ children }: { children: ReactNode }) {
  return (
    <span className="ink-wrap">
      {children}
      <svg
        className="ink ink-circle"
        viewBox="0 0 200 80"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          pathLength="1"
          d="M30 15C78 3 158 5 185 29c19 22-32 46-92 45C42 73 5 58 9 35 13 17 50 7 104 8c30 1 54 6 70 14"
        />
      </svg>
    </span>
  );
}

/** A pen tick, for lists. */
export function HandTick() {
  return (
    <svg className="hand-mark hand-tick" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4.2 13.4c2.3 1.7 3.9 3.8 5.2 6.3C12.1 13.2 16.3 8 21.4 4.1" />
    </svg>
  );
}

/** A pen cross, for lists. */
export function HandCross() {
  return (
    <svg className="hand-mark hand-cross" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5.3 5.6c4.4 3.9 8.6 8.2 13.6 13.4" />
      <path d="M19.4 4.8C14.7 9 10.6 13.6 5 19.6" />
    </svg>
  );
}

/** A pen arrow. `turn` picks the curve; the head is at the end of the stroke. */
export function HandArrow({ turn = 'down' }: { turn?: 'down' | 'up' | 'right' }) {
  const paths = {
    down: { line: 'M6 6c2 20 14 36 44 40', head: 'M38 38c5 3 9 6 13 8.6-4 2.6-8 6-12 10' },
    up: {
      line: 'M6 52C10 30 24 14 52 10',
      head: 'M40 3c4.6 2.4 8.6 4.8 12.8 6.8-3.8 3-7 6.8-10 11',
    },
    right: {
      line: 'M4 30c18-12 36-14 54-6',
      head: 'M46 13c4.4 3.4 8.8 7 13 11-5.2 1.8-10 4.2-15 7',
    },
  }[turn];
  return (
    <svg className={`hand-arrow hand-arrow-${turn}`} viewBox="0 0 64 60" aria-hidden="true">
      <path d={paths.line} />
      <path d={paths.head} />
    </svg>
  );
}
