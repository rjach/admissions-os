import Link from 'next/link';
import { AgreementArt } from '@/components/page-art';
import { Notice, PageHead } from '@/components/ui';
import { LEGAL_DRAFT_NOTICE, SUBPROCESSORS, SUBPROCESSORS_NOTE } from '@/content/legal';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata('/legal/subprocessors');

export default function SubprocessorsPage() {
  return (
    <>
      <PageHead
        eyebrow={<Link href="/legal">Legal</Link>}
        title="Subprocessors"
        lede="Every outside service that receives data from Admissions OS: what it is for, what it receives and where it runs. No customer data reaches a service before it has a data processing agreement with us."
        art={<AgreementArt draft />}
      >
        <Notice title="Draft pending counsel review">
          <p>{LEGAL_DRAFT_NOTICE}</p>
        </Notice>
      </PageHead>
      <section className="section">
        <div className="wrap stack-lg">
          <div className="table-wrap">
            <table>
              <caption className="visually-hidden">Subprocessors</caption>
              <thead>
                <tr>
                  <th scope="col">Service</th>
                  <th scope="col">Used for</th>
                  <th scope="col">Data it receives</th>
                  <th scope="col">Region</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {SUBPROCESSORS.map((vendor) => (
                  <tr key={vendor.name}>
                    <th scope="row">{vendor.name}</th>
                    <td>{vendor.purpose}</td>
                    <td>{vendor.data}</td>
                    <td>{vendor.region}</td>
                    <td>{vendor.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="fine">{SUBPROCESSORS_NOTE}</p>
          <p className="fine">This website itself loads no third-party services.</p>
        </div>
      </section>
    </>
  );
}
