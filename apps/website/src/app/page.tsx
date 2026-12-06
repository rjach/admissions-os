import Link from 'next/link';
import { ConfidenceChip, SourceList } from '@/components/pack-facts';
import { ReviewSlip } from '@/components/review-slip';
import { ButtonLink, CardLink, Eyebrow, SectionHead, Ticks } from '@/components/ui';
import { PLANS, PRICING_STATUS } from '@/content/pricing';
import { BUILD_STATUS } from '@/content/site';
import { formatDate, formatMoney, formatNprSpoken } from '@/lib/format';
import { pageMetadata } from '@/lib/metadata';
import { packFigure, packMoney, packRule, packSources } from '@/lib/packs';

export const metadata = pageMetadata('/');

const PILLARS = [
  {
    number: '01',
    title: 'Clean files',
    href: '/product/document-checks',
    text: 'It reads each document as it arrives and lists what is missing and what does not match, in plain words. Your documentation officer decides what to do about each one.',
    points: [
      'A checklist per student, from the country rules',
      'The same name, date and amount compared across every document',
      'Every finding resolved by a named person',
    ],
  },
  {
    number: '02',
    title: 'Compliant office',
    href: '/product/compliance',
    text: 'A signed agreement before any work starts. A receipt for every payment. A record for every counsellor. The quarterly report built from what is already there.',
    points: [
      'Licence and deposit register with renewal reminders',
      'No application step before the agreement is signed',
      'Grievance register and audit log',
    ],
  },
  {
    number: '03',
    title: 'Every commission claimed',
    href: '/product/commissions',
    text: 'A line for every enrolled student from the day they accept. A claim in each institution’s format. A list of what was paid short or not at all.',
    points: [
      'Students with a confirmation of enrolment and no claim, every month',
      'Payments matched to claims',
      'Planned for a later release, in the Growth plan',
    ],
  },
];

const STEPS = [
  { title: 'Enquiry', text: 'Arrives on WhatsApp, Facebook or at the desk.' },
  {
    title: 'Invite',
    text: 'The student gets a link, agrees to how their data is used and signs your agreement.',
  },
  { title: 'Documents', text: 'They upload from their phone. The file is checked.' },
  {
    title: 'Application and visa',
    text: 'Every step and deadline tracked against the checklist for that country.',
  },
  { title: 'Enrolment', text: 'Commission is tracked until it reaches your bank.' },
];

const TEAM = [
  { role: 'Owner', text: 'Compliance, file quality and money on one screen.' },
  {
    role: 'Counsellor',
    text: 'WhatsApp, students and reminders together. No retyping for each university.',
  },
  {
    role: 'Documentation officer',
    text: 'Checklists built for each student, and the mismatches found for you.',
  },
  { role: 'Finance', text: 'Receipts, VAT invoices and commission claims.' },
  {
    role: 'Student',
    text: 'A simple page on the phone: what to bring, what is missing, where things stand.',
  },
];

const WILL_NOT = [
  'It does not promise visas. Nobody can.',
  'It does not write a student’s statement. It must be the student’s own words, and universities reject statements that are not.',
  'It does not decide whether a document is real. It shows what differs; your staff decide.',
  'It does not take money from students. They pay your bank; you issue the receipt.',
];

const DATA_POINTS = [
  'Each consultancy’s data is separated from every other’s.',
  'Documents are private files, opened through links that expire within minutes, and every view is logged.',
  'Our staff cannot open your files without your approval, and you see it in your log.',
  'You can export or delete everything.',
];

const QUESTIONS = [
  {
    q: 'Do my staff have to stop using WhatsApp?',
    a: 'No. They keep the app on their phones; chats also appear in the office inbox.',
  },
  {
    q: 'Can it get my students visas?',
    a: 'No. It makes sure files are complete and consistent before they leave your office. Decisions belong to the institution and the government.',
  },
  {
    q: 'Is it approved by the ministry?',
    a: 'No software is. It is built around what the 2083 regulations ask you to keep.',
  },
  {
    q: 'Where is our data kept and who can see it?',
    a: 'Only your staff, by role. Our own staff need your approval for each support session, and it appears in your audit log. Where each service runs is listed on the subprocessors page; some regions are still being confirmed before launch.',
  },
  {
    q: 'We send students to other countries too.',
    a: 'You can track them. Detailed checklists start with Australia; more countries follow.',
  },
  { q: 'How do we pay?', a: 'In rupees, by bank transfer, with a VAT invoice.' },
  {
    q: 'What if we stop?',
    a: 'You export everything, and we delete it on the schedule in the contract.',
  },
];

export default function HomePage() {
  const deposit = packFigure('np', 'np.deposit.amount');
  const depositMoney = packMoney('np', 'np.deposit.amount');
  const reports = packRule('np', 'np.quarterly-report');
  const office = PLANS[0];

  return (
    <>
      <section className="hero ruled">
        <div className="wrap hero-grid">
          <div className="hero-copy">
            <p className="eyebrow reveal">The office system for study-abroad consultancies</p>
            <h1 className="display reveal reveal-2">
              <span>Every file checked.</span>
              <span>Every rule met.</span>
              <span>Every commission claimed.</span>
            </h1>
            <p className="lede reveal reveal-3">
              It reads your students’ documents, keeps your licence paperwork ready and shows what
              each university owes you.
            </p>
            <div className="actions reveal reveal-4">
              <ButtonLink href="/demo" arrow>
                Book a demo in Kathmandu
              </ButtonLink>
              <ButtonLink href="/tools/compliance-self-check" variant="secondary">
                Check your office against the 2083 rules
              </ButtonLink>
            </div>
            <p className="fine reveal reveal-4">
              Built in Kathmandu. Works with the WhatsApp your team already uses. {BUILD_STATUS}
            </p>
          </div>
          <ReviewSlip />
        </div>
      </section>

      <section className="section" aria-labelledby="why-now">
        <div className="wrap">
          <div className="section-head">
            <Eyebrow>Why now</Eyebrow>
            <h2 id="why-now" className="heading">
              2026 changed what an office has to prove.
            </h2>
          </div>
          <div className="cards cards-3">
            <article className="card">
              <p className="card-ref">The deposit</p>
              <h3 className="subheading">
                {formatNprSpoken(depositMoney.amount_minor)} for each office
              </h3>
              <p className="muted small">
                Held for the main office and for each branch, and rules that can forfeit it.
              </p>
              <ConfidenceChip confidence={deposit.confidence} />
            </article>
            <article className="card">
              <p className="card-ref">The refusals</p>
              <h3 className="subheading">Nepal is at Australia’s highest evidence level</h3>
              <p className="muted small">
                Evidence Level 3 since 8 January 2026. Universities are watching every agent’s
                files.
              </p>
              <ConfidenceChip confidence="M" />
              <details>
                <summary className="fine">Sources</summary>
                <div className="small">
                  <SourceList sources={packSources('au', ['A8', 'A9'])} />
                </div>
              </details>
            </article>
            <article className="card">
              <p className="card-ref">The reports</p>
              <h3 className="subheading">Agreements, receipts and quarterly figures, on request</h3>
              <p className="muted small">{reports.rule_en}</p>
              <ConfidenceChip confidence={reports.confidence} />
            </article>
          </div>
          <p className="fine section-foot">
            Sources and checked-on dates ({formatDate(deposit.retrieved_on)}) are on{' '}
            <Link href="/compliance/nepal-2083">the 2083 regulations page</Link>.
          </p>
        </div>
      </section>

      <section className="section" aria-labelledby="what-it-does">
        <div className="wrap">
          <div className="section-head">
            <Eyebrow>What it does</Eyebrow>
            <h2 id="what-it-does" className="heading">
              Three jobs your office does by hand today.
            </h2>
          </div>
          <div className="pillars">
            {PILLARS.map((pillar) => (
              <article key={pillar.number} className="pillar">
                <p className="pillar-number" aria-hidden="true">
                  {pillar.number}
                </p>
                <div className="stack">
                  <h3 className="heading">{pillar.title}</h3>
                  <p className="muted">{pillar.text}</p>
                  <Link href={pillar.href} className="card-link">
                    How {pillar.title.toLowerCase()} works
                  </Link>
                </div>
                <Ticks items={pillar.points} />
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="journey">
        <div className="wrap">
          <div className="section-head">
            <Eyebrow>How a student moves through it</Eyebrow>
            <h2 id="journey" className="heading">
              From the first message to the last commission payment.
            </h2>
          </div>
          <ol className="steps">
            {STEPS.map((step) => (
              <li key={step.title}>
                <h3 className="subheading">{step.title}</h3>
                <p className="small muted">{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section" aria-labelledby="team">
        <div className="wrap">
          <div className="section-head">
            <Eyebrow>For your team</Eyebrow>
            <h2 id="team" className="heading">
              Each person sees their part.
            </h2>
          </div>
          <div className="cards cards-team">
            {TEAM.map((member) => (
              <article key={member.role} className="card">
                <p className="card-ref">{member.role}</p>
                <p>{member.text}</p>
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
              You have heard the opposite from other vendors.
            </h2>
            <p className="muted">A careful owner should know the limits before the features.</p>
          </div>
          <Ticks items={WILL_NOT} negative />
        </div>
      </section>

      <section className="section" aria-labelledby="data">
        <div className="wrap split">
          <div className="stack">
            <Eyebrow>Your students’ data</Eyebrow>
            <h2 id="data" className="heading">
              Passports and bank statements deserve more than a shared drive.
            </h2>
            <Link href="/security" className="card-link">
              Security and data handling
            </Link>
          </div>
          <Ticks items={DATA_POINTS} />
        </div>
      </section>

      <section className="section" aria-labelledby="partners">
        <div className="wrap split">
          <div className="stack">
            <Eyebrow>Founding partners</Eyebrow>
            <h2 id="partners" className="heading">
              We are looking for a small group of consultancies in Kathmandu.
            </h2>
            <p className="muted">
              Help shape the first release. Half price for a year, and a weekly session with the
              people building it.
            </p>
          </div>
          <div className="stack">
            <p className="muted">
              We will publish case studies only with a customer’s permission and measured results.
              Until then, there are none here.
            </p>
            <div className="actions">
              <ButtonLink href="/customers" variant="secondary">
                About founding partners
              </ButtonLink>
            </div>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="tools">
        <div className="wrap">
          <SectionHead
            eyebrow="Free tools"
            title="Useful on their own. No account needed."
            lede="They run in your browser and send nothing to us."
          />
          <div className="cards cards-3">
            <Link href="/tools/compliance-self-check" className="card">
              <p className="card-ref">For owners</p>
              <h3 className="subheading">2083 compliance self-check</h3>
              <p className="small muted">20 questions. A list of gaps, each with its rule.</p>
              <CardLink>Start the check</CardLink>
            </Link>
            <Link href="/tools/australia-funds-calculator" className="card">
              <p className="card-ref">For students and counsellors</p>
              <h3 className="subheading">Australia funds calculator</h3>
              <p className="small muted">Course fee, living costs and travel, in AUD and NPR.</p>
              <CardLink>Open the calculator</CardLink>
            </Link>
            <Link href="/tools/commission-leak-estimator" className="card">
              <p className="card-ref">For owners</p>
              <h3 className="subheading">Commission at stake</h3>
              <p className="small muted">Your own numbers, and where money goes unclaimed.</p>
              <CardLink>Work it out</CardLink>
            </Link>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="price">
        <div className="wrap split">
          <div className="stack">
            <Eyebrow>Pricing</Eyebrow>
            <h2 id="price" className="heading">
              From {office ? formatMoney(office.nprMonthlyMinor, 'NPR') : ''} per office per month.
            </h2>
            <p className="muted">
              Billed in rupees with a VAT invoice. A 30-day paid pilot, refunded if it does not
              help.
            </p>
            <p className="fine">{PRICING_STATUS.label}: not yet tested with customers.</p>
          </div>
          <div className="actions">
            <ButtonLink href="/pricing" variant="secondary" arrow>
              See pricing
            </ButtonLink>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="questions">
        <div className="wrap split">
          <div className="stack">
            <Eyebrow>Questions</Eyebrow>
            <h2 id="questions" className="heading">
              What owners ask first.
            </h2>
          </div>
          <div className="faq">
            {QUESTIONS.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="callout">
            <h2 className="title">Bring one student file. See what it finds.</h2>
            <p className="lede">
              Book a 30-minute demo at your office in Kathmandu, or online. Until the product is
              ready, we walk through a synthetic file.
            </p>
            <div className="actions">
              <ButtonLink href="/demo" arrow>
                Book a demo
              </ButtonLink>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
