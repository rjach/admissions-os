import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode } from 'react';

export function ButtonLink({
  href,
  children,
  variant = 'primary',
  arrow = false,
}: {
  href: string;
  children: ReactNode;
  variant?: 'primary' | 'secondary';
  arrow?: boolean;
}) {
  return (
    <Link href={href} className={`btn btn-${variant}`}>
      {children}
      {arrow ? <ArrowRight aria-hidden="true" /> : null}
    </Link>
  );
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="eyebrow">{children}</p>;
}

/**
 * The heading at the top of an inner page.
 *
 * @param eyebrow - The handwritten line above the title. May hold a link back to a parent page.
 * @param art - A drawing shown beside the heading on wide screens. Decoration only.
 * @param children - Anything that belongs under the lede: actions, chips or a notice.
 */
export function PageHead({
  eyebrow,
  title,
  lede,
  art,
  children,
}: {
  eyebrow: ReactNode;
  title: string;
  lede?: ReactNode;
  art?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className={art ? 'page-head page-head-art' : 'page-head'}>
      <div className="wrap">
        <div className="page-head-copy">
          <Eyebrow>{eyebrow}</Eyebrow>
          <h1 className="title">{title}</h1>
          {lede ? <p className="lede">{lede}</p> : null}
          {children}
        </div>
        {art ? <div className="page-head-figure">{art}</div> : null}
      </div>
    </header>
  );
}

export function SectionHead({
  eyebrow,
  title,
  lede,
}: {
  eyebrow: string;
  title: string;
  lede?: ReactNode;
}) {
  return (
    <div className="section-head">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="heading">{title}</h2>
      {lede ? <p className="lede">{lede}</p> : null}
    </div>
  );
}

export function Notice({
  title,
  children,
  tone = 'warn',
}: {
  title: string;
  children: ReactNode;
  tone?: 'warn' | 'accent' | 'plain';
}) {
  return (
    <div className={`notice${tone === 'warn' ? '' : ` notice-${tone}`}`} role="note">
      <p className="notice-title">{title}</p>
      <div className="small">{children}</div>
    </div>
  );
}

export function Chip({ children, tone }: { children: ReactNode; tone?: 'ok' | 'warn' | 'accent' }) {
  return <span className={`chip${tone ? ` chip-${tone}` : ''}`}>{children}</span>;
}

export function Ticks({ items, negative = false }: { items: string[]; negative?: boolean }) {
  return (
    <ul className={`ticks${negative ? ' no' : ''}`}>
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

export function CardLink({ children }: { children: ReactNode }) {
  return (
    <span className="card-link">
      {children}
      <ArrowRight aria-hidden="true" />
    </span>
  );
}
