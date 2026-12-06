import { FigureFact, PackStatus, RuleFact } from '@/components/pack-facts';
import { ButtonLink, Eyebrow, Notice, PageHead } from '@/components/ui';
import { formatNprSpoken } from '@/lib/format';
import { pageMetadata } from '@/lib/metadata';
import { packFigure, packManifest, packMoney, packRules } from '@/lib/packs';

export const metadata = pageMetadata('/compliance/nepal-2083');

/** How the product handles each duty (docs/09-compliance-and-legal.md, part 1). */
const PRODUCT_CONTROL: Record<string, string> = {
  'np.licence': 'A licence register for each office, with reminders from 90 days before expiry.',
  'np.deposit': 'The deposit record and its documents, kept with each office’s licence.',
  'np.counsellor':
    'A counsellor register with degree and training certificates, and a warning when someone without records is given students.',
  'np.agreement':
    'An agreement template and a gate: no application step until the student has signed. Each signed copy keeps its timestamp.',
  'np.fee-channel':
    'No cash option. Numbered receipts and VAT invoices for every payment, with the channel recorded.',
  'np.fee-publication':
    'The fee schedule drives every invoice. A different fee needs a reason and a manager’s approval, and is logged.',
  'np.provider-check':
    'An institution register: no student is sent to an institution without its registration code and accreditation evidence.',
  'np.noc-before-payment': 'The tuition payment step stays locked until the NOC is recorded.',
  'np.quarterly-report': 'A report builder that uses what is already recorded, kept as a snapshot.',
  'np.annual-report': 'Exports for your accountant, and the year’s records in one place.',
  'np.grievance': 'A grievance register, and a complaint button in the student’s portal.',
  'np.retention': 'A retention schedule applied to each kind of record.',
};

/** Licence fees are left out: the pack says not to show them until the gazette text is read. */
const SHOWN_FIGURES = [
  'np.deposit.amount',
  'np.renewal.apply_before_expiry',
  'np.renewal.late_window',
  'np.renewal.late_fine',
  'np.retention.fee_receipts',
  'np.annual_report.deadline',
];

export default function Nepal2083Page() {
  const deposit = packMoney('np', 'np.deposit.amount');
  const manifest = packManifest('np');
  const rules = packRules('np');

  return (
    <>
      <PageHead
        eyebrow="Compliance · Nepal"
        title="Nepal’s 2083 consultancy regulations: what your office must have ready"
        lede={`Each office needs a federal licence renewed every year, a security deposit (reported as ${formatNprSpoken(deposit.amount_minor)} per office), a qualified counsellor, a written agreement with every student before any service, fees by bank only with receipts, and quarterly and annual reports. Each duty is set out below with its sources, and how Admissions OS handles it.`}
      >
        <div className="actions">
          <ButtonLink href="/tools/compliance-self-check" arrow>
            Check your office in 20 questions
          </ButtonLink>
        </div>
      </PageHead>

      <section className="section">
        <div className="wrap two-col">
          <div className="stack-lg">
            <Notice title="Read this first" tone="accent">
              <p>
                We have not yet read the gazette text of the regulations. The duties below come from
                newspaper reports and law-firm guides, which disagree on some fees, so we do not
                show licence fees at all. A Nepali lawyer will check every item before this page is
                presented as reviewed. This is not legal advice.
              </p>
            </Notice>

            <div className="stack" id="duties">
              <Eyebrow>The duties, one by one</Eyebrow>
              <h2 className="heading">What the regulations ask, and what the product does</h2>
            </div>
            <div>
              {rules.map((rule) => (
                <RuleFact key={rule.code} rule={rule}>
                  {PRODUCT_CONTROL[rule.code] ? (
                    <p className="small muted">
                      <strong>In Admissions OS:</strong> {PRODUCT_CONTROL[rule.code]}
                    </p>
                  ) : null}
                  {rule.note_en ? <p className="fine">Note: {rule.note_en}</p> : null}
                </RuleFact>
              ))}
            </div>

            <div className="stack" id="figures">
              <Eyebrow>Figures</Eyebrow>
              <h2 className="heading">Amounts and periods, as reported</h2>
              <p className="muted">
                Where sources disagree, both values are shown. Low-confidence figures rest on a
                single secondary source.
              </p>
            </div>
            <div>
              {SHOWN_FIGURES.map((code) => (
                <FigureFact key={code} figure={packFigure('np', code)} />
              ))}
            </div>
          </div>
          <aside className="stack">
            <PackStatus pack="np" />
            <div className="aside-box">
              <p className="subheading">On this page</p>
              <ul className="toc">
                <li>
                  <a href="#duties">The duties</a>
                </li>
                <li>
                  <a href="#figures">Figures</a>
                </li>
              </ul>
              <p className="fine">Nepal pack version {manifest.version}.</p>
            </div>
          </aside>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="callout">
            <h2 className="title">When the ministry calls, open one screen.</h2>
            <p className="lede">
              Licence, agreements, receipts and students sent, from what your office already
              records.
            </p>
            <div className="actions">
              <ButtonLink href="/demo" arrow>
                Book a demo
              </ButtonLink>
              <ButtonLink href="/product/compliance" variant="secondary">
                How compliance works
              </ButtonLink>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
