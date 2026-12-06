import { Activity } from 'lucide-react';
import { ButtonLink, PageHead } from '@/components/ui';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata('/status');

export default function StatusPage() {
  return (
    <>
      <PageHead
        eyebrow="Status"
        title="Service status"
        lede="Admissions OS is not yet running for customers, so there is no uptime to report."
      />
      <section className="section">
        <div className="wrap">
          <div className="empty">
            <Activity aria-hidden="true" />
            <h2 className="subheading">No status page yet</h2>
            <p className="small muted">
              Before the first customer goes live, we will publish live service status on a separate
              status page and link it here. We will not show figures we have not measured.
            </p>
            <ButtonLink href="/changelog" variant="secondary">
              See what has shipped
            </ButtonLink>
          </div>
        </div>
      </section>
    </>
  );
}
