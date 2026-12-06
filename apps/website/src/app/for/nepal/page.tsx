import Link from 'next/link';
import { FigureFact, PackStatus } from '@/components/pack-facts';
import { ButtonLink, Eyebrow, PageHead, Ticks } from '@/components/ui';
import { PLANS } from '@/content/pricing';
import { formatMoney, formatNprSpoken } from '@/lib/format';
import { pageMetadata } from '@/lib/metadata';
import { packFigure, packMoney } from '@/lib/packs';

export const metadata = pageMetadata('/for/nepal');

const OWNER_QUESTIONS = [
  'How many students did you enrol in Australia last year, and what is your average commission?',
  'When did you last find a commission you had not claimed?',
  'How many hours did the last ministry request take?',
  'What does a file returned by a university cost you in delay and reputation?',
];

export default function ForNepalPage() {
  const deposit = packMoney('np', 'np.deposit.amount');
  const office = PLANS[0];

  return (
    <>
      <PageHead
        eyebrow="For consultancies in Nepal"
        title={`${formatNprSpoken(deposit.amount_minor)} on deposit for each office. Keep the paperwork that protects it.`}
        lede="Admissions OS checks every student file, keeps your ministry paperwork ready and tells you which university still owes you money."
      >
        <div className="actions">
          <ButtonLink href="/demo" arrow>
            Book a demo in Kathmandu
          </ButtonLink>
          <ButtonLink href="/tools/compliance-self-check" variant="secondary">
            Take the 2083 self-check
          </ButtonLink>
        </div>
      </PageHead>

      <section className="section" aria-labelledby="stakes">
        <div className="wrap two-col">
          <div className="stack-lg">
            <div className="stack">
              <Eyebrow>What is at stake</Eyebrow>
              <h2 id="stakes" className="heading">
                The rules changed in 2026. Most offices still run on folders and memory.
              </h2>
              <p className="muted">
                A licence and a deposit for each office. A written agreement before any service. A
                receipt for every payment, by bank only. Quarterly reports. A missing piece can cost
                the licence.
              </p>
            </div>
            <div>
              <FigureFact figure={packFigure('np', 'np.deposit.amount')} />
              <FigureFact figure={packFigure('np', 'np.renewal.apply_before_expiry')} />
              <FigureFact figure={packFigure('np', 'np.renewal.late_window')} />
            </div>
            <Link href="/compliance/nepal-2083" className="card-link">
              Every 2083 rule, with sources
            </Link>
          </div>
          <aside>
            <PackStatus pack="np" />
          </aside>
        </div>
      </section>

      <section className="section" aria-labelledby="help">
        <div className="wrap split">
          <div className="stack">
            <Eyebrow>What changes in your office</Eyebrow>
            <h2 id="help" className="heading">
              Three things you can show, any day.
            </h2>
          </div>
          <Ticks
            items={[
              'Clean files: every document read, every mismatch listed, before the file leaves your office.',
              'A compliant office: licence, agreements, receipts and the quarterly report on one screen.',
              'Every commission claimed: who enrolled, what is owed and what has not arrived (in a later release).',
              'The office keeps the relationship: WhatsApp on the office number, with history that stays when a counsellor leaves.',
            ]}
          />
        </div>
      </section>

      <section className="section" aria-labelledby="value">
        <div className="wrap split">
          <div className="stack">
            <Eyebrow>Is it worth it</Eyebrow>
            <h2 id="value" className="heading">
              Use your own numbers, not ours.
            </h2>
            <p className="muted">
              The Office plan is {office ? formatMoney(office.nprMonthlyMinor, 'NPR') : ''} per
              office per month, billed in rupees with a VAT invoice. Ask yourself:
            </p>
          </div>
          <Ticks items={OWNER_QUESTIONS} />
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="callout">
            <h2 className="title">Bring one student file. See what it finds.</h2>
            <p className="lede">
              A 30-minute demo at your office in Kathmandu. Your documentation officer is welcome.
            </p>
            <div className="actions">
              <ButtonLink href="/demo" arrow>
                Book a demo
              </ButtonLink>
              <ButtonLink href="/pricing" variant="secondary">
                Prices in rupees
              </ButtonLink>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
