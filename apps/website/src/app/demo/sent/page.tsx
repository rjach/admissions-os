import { CheckCircle2 } from 'lucide-react';
import { type Metadata } from 'next';
import { ButtonLink } from '@/components/ui';

export const metadata: Metadata = { title: 'Request sent', robots: { index: false } };

export default function DemoSentPage() {
  return (
    <section className="section ruled">
      <div className="wrap">
        <div className="empty">
          <CheckCircle2 aria-hidden="true" />
          <p className="eyebrow">Request sent</p>
          <h1 className="title">Thank you. We will reply by email.</h1>
          <p className="muted">
            Your request went to our team by email. This website did not keep a copy.
          </p>
          <div className="actions">
            <ButtonLink href="/tools/compliance-self-check">Try the 2083 self-check</ButtonLink>
            <ButtonLink href="/" variant="secondary">
              Home
            </ButtonLink>
          </div>
        </div>
      </div>
    </section>
  );
}
