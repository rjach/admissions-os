import { EmptyFrameArt } from '@/components/page-art';
import { ButtonLink, Eyebrow, PageHead, Ticks } from '@/components/ui';
import { FOUNDING_PARTNER_OFFER } from '@/content/pricing';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata('/customers');

export default function CustomersPage() {
  return (
    <>
      <PageHead
        eyebrow="Customers"
        title="Case studies are coming."
        lede="We will publish a case study only with the customer’s name and permission, and with measured results: hours per file, files returned, commission recovered. Until then, this page has no logos and no quotes."
        art={<EmptyFrameArt />}
      />
      <section className="section">
        <div className="wrap split">
          <div className="stack">
            <Eyebrow>{FOUNDING_PARTNER_OFFER.title}</Eyebrow>
            <h2 className="heading">Be one of the first ten.</h2>
            <p className="muted">{FOUNDING_PARTNER_OFFER.text}</p>
            <div className="actions">
              <ButtonLink href="/demo" arrow>
                Talk to us
              </ButtonLink>
            </div>
          </div>
          <div className="stack">
            <Eyebrow>What we measure with a partner</Eyebrow>
            <Ticks
              items={[
                'The measure is agreed and written down before the pilot starts.',
                'Hours your documentation officer spends per file, before and after.',
                'Files returned by a university or the embassy for a missing or mismatched document.',
                'Commission found that had not been claimed.',
                'Time taken to answer a ministry request.',
              ]}
            />
          </div>
        </div>
      </section>
    </>
  );
}
