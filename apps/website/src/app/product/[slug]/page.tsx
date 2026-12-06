import { type Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ButtonLink, Chip, Eyebrow, Notice, Ticks } from '@/components/ui';
import { PRODUCT_MODULES, productBySlug, RELEASE_LABEL } from '@/content/products';
import { pageMetadata } from '@/lib/metadata';

interface Props {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams() {
  return PRODUCT_MODULES.map((productModule) => ({ slug: productModule.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return productBySlug(slug) ? pageMetadata(`/product/${slug}`) : {};
}

export default async function ProductModulePage({ params }: Props) {
  const { slug } = await params;
  const productModule = productBySlug(slug);
  if (!productModule) notFound();
  const others = PRODUCT_MODULES.filter((other) => other.slug !== productModule.slug);

  return (
    <>
      <header className="page-head ruled">
        <div className="wrap">
          <Eyebrow>
            <Link href="/product">Product</Link> / {productModule.name}
          </Eyebrow>
          <h1 className="title">{productModule.headline}</h1>
          <p className="lede">{productModule.summary}</p>
          <div className="actions">
            <Chip tone={productModule.release === 'first' ? 'ok' : undefined}>
              {RELEASE_LABEL[productModule.release]}
            </Chip>
            <Chip>From the {productModule.plan} plan</Chip>
          </div>
        </div>
      </header>

      <section className="section">
        <div className="wrap split">
          <div className="stack">
            <Eyebrow>The problem</Eyebrow>
            <p className="lede">{productModule.problem}</p>
          </div>
          {productModule.example ? (
            <figure className="slip">
              <div className="slip-head">
                <span>{productModule.example.label}</span>
                <span aria-hidden="true">Illustration</span>
              </div>
              <p className="finding-plain">{productModule.example.text}</p>
            </figure>
          ) : null}
        </div>
      </section>

      <section className="section" aria-labelledby="does">
        <div className="wrap">
          <div className="section-head">
            <Eyebrow>What it does</Eyebrow>
            <h2 id="does" className="heading">
              For {productModule.forWhom.charAt(0).toLowerCase() + productModule.forWhom.slice(1)}
            </h2>
          </div>
          <div className="cards cards-3">
            {productModule.does.map((item, index) => (
              <article key={item.title} className="card">
                <p className="card-ref">{String(index + 1).padStart(2, '0')}</p>
                <h3 className="subheading">{item.title}</h3>
                <p className="small muted">{item.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="limits">
        <div className="wrap split">
          <div className="stack">
            <Eyebrow>What it will not do</Eyebrow>
            <h2 id="limits" className="heading">
              The limits, stated plainly.
            </h2>
          </div>
          <Ticks items={productModule.wontDo} negative />
        </div>
      </section>

      <section className="section">
        <div className="wrap stack-lg">
          {productModule.release === 'later' ? (
            <Notice title="Planned for a later release">
              <p>
                This module is designed but not yet built. Founding partners help decide what it
                does first.
              </p>
            </Notice>
          ) : null}
          <div className="actions">
            <ButtonLink href="/demo" arrow>
              Book a demo
            </ButtonLink>
            <ButtonLink href="/pricing" variant="secondary">
              See pricing
            </ButtonLink>
          </div>
          <nav aria-label="Other modules" className="stack">
            <p className="fine">Other modules</p>
            <div className="actions">
              {others.map((other) => (
                <Link
                  key={other.slug}
                  href={`/product/${other.slug}`}
                  className="btn btn-secondary"
                >
                  {other.name}
                </Link>
              ))}
            </div>
          </nav>
        </div>
      </section>
    </>
  );
}
