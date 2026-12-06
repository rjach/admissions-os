import Link from 'next/link';
import { BOILERPLATE, FOOTER_NAV, SITE_NAME } from '@/content/site';
import { BrandMark } from './brand-mark';

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap">
        <div className="footer-grid">
          <div className="brand-col">
            <Link href="/" className="brand">
              <BrandMark />
              <span>{SITE_NAME}</span>
            </Link>
            <p className="small muted">{BOILERPLATE}</p>
          </div>
          {FOOTER_NAV.map((group) => (
            <nav key={group.heading} aria-labelledby={`footer-${group.heading}`}>
              <h2 id={`footer-${group.heading}`}>{group.heading}</h2>
              <ul>
                {group.links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href}>{link.label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="footer-base fine">
          <p>Software for consultancies. Not a visa service, and no one can promise a visa.</p>
          <p>Built in Kathmandu.</p>
        </div>
      </div>
    </footer>
  );
}
