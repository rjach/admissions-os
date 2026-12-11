import { Menu, X } from 'lucide-react';
import Link from 'next/link';
import { PRIMARY_NAV, SITE_NAME } from '@/content/site';
import { Brand } from './brand-mark';
import { NavLink } from './nav-link';
import { ThemeSwitch } from './theme-switch';

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="wrap">
        <Link href="/" className="brand" aria-label={`${SITE_NAME}, home`}>
          <Brand />
        </Link>
        <nav className="nav-desktop" aria-label="Main">
          {PRIMARY_NAV.map((link) => (
            <NavLink key={link.href} href={link.href}>
              {link.label}
            </NavLink>
          ))}
        </nav>
        <div className="header-actions">
          <ThemeSwitch />
          <Link href="/demo" className="btn btn-primary btn-sm">
            Book a demo
          </Link>
          {/* A disclosure, not a script: the phone menu works before any JavaScript loads. */}
          <details className="menu">
            <summary aria-label="Menu">
              <Menu aria-hidden="true" size={20} className="menu-open" />
              <X aria-hidden="true" size={20} className="menu-close" />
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
