import { BellArt } from '@/components/page-art';
import { ButtonLink, PageHead } from '@/components/ui';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata('/status');

export default function StatusPage() {
  return (
    <>
      <PageHead
        eyebrow="Status"
        title="Service status"
        lede="Live service status for Admissions OS will be shown here."
        art={<BellArt />}
      />
      <section className="section">
        <div className="wrap">
          <div className="empty">
            <h2 className="subheading">Nothing to report yet</h2>
            <p className="small muted">
              When our first customers start using Admissions OS, we will link a live status page
              here. We only show figures we have measured.
            </p>
            <ButtonLink href="/changelog" variant="secondary">
              See what is new
            </ButtonLink>
          </div>
        </div>
      </section>
    </>
  );
}
