import { type Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AgreementArt } from '@/components/page-art';
import { Notice, PageHead } from '@/components/ui';
import {
  LEGAL_DOCUMENTS,
  LEGAL_DRAFT_NOTICE,
  LEGAL_LAST_EDITED,
  legalBySlug,
} from '@/content/legal';
import { formatDate } from '@/lib/format';
import { pageMetadata } from '@/lib/metadata';

interface Props {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams() {
  return LEGAL_DOCUMENTS.map((document) => ({ slug: document.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return legalBySlug(slug) ? pageMetadata(`/legal/${slug}`) : {};
}

const anchor = (heading: string) => heading.toLowerCase().replace(/[^a-z0-9]+/g, '-');

export default async function LegalDocumentPage({ params }: Props) {
  const { slug } = await params;
  const document = legalBySlug(slug);
  if (!document) notFound();

  return (
    <>
      <PageHead
        eyebrow={<Link href="/legal">Legal</Link>}
        title={document.title}
        lede={document.summary}
        art={<AgreementArt draft />}
      >
        <Notice title="Draft pending counsel review">
          <p>{LEGAL_DRAFT_NOTICE}</p>
        </Notice>
      </PageHead>
      <section className="section">
        <div className="wrap two-col">
          <div className="prose">
            {document.sections.map((section) => (
              <section key={section.heading} id={anchor(section.heading)} className="stack">
                <h2>{section.heading}</h2>
                {section.paragraphs?.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
                {section.items ? (
                  <ul>
                    {section.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ))}
          </div>
          <aside className="aside-box">
            <p className="subheading">Contents</p>
            <ul className="toc">
              {document.sections.map((section) => (
                <li key={section.heading}>
                  <a href={`#${anchor(section.heading)}`}>{section.heading}</a>
                </li>
              ))}
            </ul>
            <p className="fine">Draft last edited {formatDate(LEGAL_LAST_EDITED)}.</p>
          </aside>
        </div>
      </section>
    </>
  );
}
