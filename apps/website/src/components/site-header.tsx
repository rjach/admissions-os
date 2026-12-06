import { Menu } from 'lucide-react';
import Link from 'next/link';
import { PRIMARY_NAV, SITE_NAME } from '@/content/site';
import { BrandMark } from './brand-mark';
import { NavLink } from './nav-link';

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="wrap">
        <Link href="/" className="brand" aria-label={`${SITE_NAME}, home`}>
          <BrandMark />
          <span>{SITE_NAME}</span>
        </Link>
        <nav className="nav-desktop" aria-label="Main">
          {PRIMARY_NAV.map((link) => (
            <NavLink key={link.href} href={link.href}>
              {link.label}
            </NavLink>
          ))}
        </nav>
        <div className="header-actions">
          <Link href="/demo" className="btn btn-primary">
            Book a demo
          </Link>
          {/* A disclosure, not a script: the phone menu works before any JavaScript loads. */}
          <details className="menu">
            <summary>
              <Menu aria-hidden="true" size={18} />
              Menu
            </summary>
            <nav className="menu-panel" aria-label="Main">
              {PRIMARY_NAV.map((link) => (
                <Link key={link.href} href={link.href}>
                  {link.label}
                </Link>
              ))}
              <Link href="/demo" className="btn btn-primary">
                Book a demo
              </Link>
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}
