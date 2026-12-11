import Link from 'next/link';
import { FolderArt } from '@/components/home/sketches';
import { ButtonLink, CardLink, Chip, PageHead } from '@/components/ui';
import { COMING_SOON, PRODUCT_MODULES } from '@/content/products';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata('/product');

export default function ProductPage() {
  return (
    <>
      <PageHead
        eyebrow="Product"
        title="One system for the work your office does by hand."
        lede="Each module removes a task: a document chased, a field retyped, a report compiled, a claim calculated."
        art={<FolderArt className="head-art head-art-folder" />}
      />
      <section className="section">
        <div className="wrap stack-lg">
          <div className="cards cards-2">
            {PRODUCT_MODULES.map((productModule) => (
              <Link
                key={productModule.slug}
                href={`/product/${productModule.slug}`}
                className="card"
              >
                {productModule.release === 'later' ? <Chip>{COMING_SOON}</Chip> : null}
                <h2 className="heading">{productModule.name}</h2>
                <p className="muted">{productModule.summary}</p>
                <CardLink>Read about {productModule.name.toLowerCase()}</CardLink>
              </Link>
            ))}
          </div>
          <div className="actions">
            <ButtonLink href="/demo" arrow>
              Book a demo
            </ButtonLink>
            <ButtonLink href="/pricing" variant="secondary">
              See pricing
            </ButtonLink>
          </div>
        </div>
      </section>
    </>
  );
}
