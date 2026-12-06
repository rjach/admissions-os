'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode } from 'react';

/** A navigation link that marks itself as the current page or section. */
export function NavLink({ href, children }: { href: string; children: ReactNode }) {
  const pathname = usePathname();
  const section = href.split('/').slice(0, 2).join('/');
  const isCurrent = pathname === href || (section !== '' && pathname.startsWith(`${section}/`));
  return (
    <Link href={href} aria-current={isCurrent ? 'page' : undefined}>
      {children}
    </Link>
  );
}
