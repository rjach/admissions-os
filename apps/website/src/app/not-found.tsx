import { FileQuestion } from 'lucide-react';
import { type Metadata } from 'next';
import { ButtonLink } from '@/components/ui';

export const metadata: Metadata = { title: 'Page not found', robots: { index: false } };

export default function NotFound() {
  return (
    <section className="section ruled">
      <div className="wrap">
        <div className="empty">
          <FileQuestion aria-hidden="true" />
          <p className="eyebrow">Not found</p>
          <h1 className="title">This page is not in the file.</h1>
          <p className="muted">It may have moved, or the address may have a typo.</p>
          <div className="actions">
            <ButtonLink href="/">Go to the home page</ButtonLink>
            <ButtonLink href="/tools" variant="secondary">
              Free tools
            </ButtonLink>
          </div>
        </div>
      </div>
    </section>
  );
}
