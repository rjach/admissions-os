import Link from 'next/link';
import { BOILERPLATE, FOOTER_NAV } from '@/content/site';
import { Brand } from './brand-mark';
import { Hills } from './home/sketches';

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap">
        <div className="footer-grid">
          <div className="brand-col">
            <Link href="/" className="brand">
              <Brand />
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
        <div className="footer-base">
          <p className="fine">
            Software for consultancies. Not a visa service, and no one can promise a visa.
          </p>
          <p className="signoff">
            <Hills />
            Built in Kathmandu.
          </p>
        </div>
      </div>
    </footer>
  );
}
