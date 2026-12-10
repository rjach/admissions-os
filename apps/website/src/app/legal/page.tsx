import Link from 'next/link';
import { AgreementArt } from '@/components/page-art';
import { CardLink, Notice, PageHead } from '@/components/ui';
import { LEGAL_DOCUMENTS, LEGAL_DRAFT_NOTICE } from '@/content/legal';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata('/legal');

export default function LegalIndexPage() {
  return (
    <>
      <PageHead
        eyebrow="Legal"
        title="Legal documents"
        lede="Written in plain words, so you know what you are agreeing to."
        art={<AgreementArt draft />}
      >
        <Notice title="Drafts">
          <p>{LEGAL_DRAFT_NOTICE}</p>
        </Notice>
      </PageHead>
      <section className="section">
        <div className="wrap">
          <div className="cards cards-3">
            {LEGAL_DOCUMENTS.map((document) => (
              <Link key={document.slug} href={`/legal/${document.slug}`} className="card">
                <h2 className="subheading">{document.title}</h2>
                <p className="small muted">{document.summary}</p>
                <CardLink>Read the draft</CardLink>
              </Link>
            ))}
            <Link href="/legal/subprocessors" className="card">
              <h2 className="subheading">Subprocessors</h2>
              <p className="small muted">
                The services that receive data, what each receives and where it runs.
              </p>
              <CardLink>See the list</CardLink>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
