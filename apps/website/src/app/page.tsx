import Link from 'next/link';
import { type ComponentType } from 'react';
import { ClipboardArt, LedgerArt, ShelfArt } from '@/components/home/chapter-art';
import { DeskMat } from '@/components/desk-mat';
import { DeskScene } from '@/components/home/desk-scene';
import { RoleTabs } from '@/components/home/role-tabs';
import {
  CalculatorArt,
  JourneySketch,
  PaperPlane,
  SelfCheckArt,
  TapeArt,
  type JourneySketchName,
} from '@/components/home/sketches';
import { Circled, HandArrow, HandCross, Underlined } from '@/components/ink';
import { ConfidenceChip, SourceList } from '@/components/pack-facts';
import { ButtonLink, CardLink, Chip, Eyebrow, Ticks } from '@/components/ui';
import { PLANS, PRICING_STATUS } from '@/content/pricing';
import { BUILD_STATUS } from '@/content/site';
import { formatMoney, formatNprSpoken } from '@/lib/format';
import { pageMetadata } from '@/lib/metadata';
import { packFigure, packMoney, packRule, packSources } from '@/lib/packs';

export const metadata = pageMetadata('/');

interface Pillar {
  art: ComponentType;
  title: string;
  headline: string;
  href: string;
  linkLabel: string;
  planned: boolean;
  text: string;
  points: string[];
}

const PILLARS: Pillar[] = [
  {
    art: ClipboardArt,
    title: 'Clean files',
    headline: 'Every document read as it arrives.',
    href: '/product/document-checks',
    linkLabel: 'How document checks work',
    planned: false,
    text: 'It reads each document as it arrives and lists what is missing and what does not match, in plain words. Your documentation officer decides what to do about each one.',
    points: [
      'A checklist per student, from the country rules',
      'The same name, date and amount compared across every document',
      'Every finding resolved by a named person',
    ],
  },
  {
    art: ShelfArt,
    title: 'Compliant office',
    headline: 'The licence paperwork, kept as the work happens.',
    href: '/product/compliance',
    linkLabel: 'How the compliance hub works',
    planned: false,
    text: 'A signed agreement before any work starts. A receipt for every payment. A record for every counsellor. The quarterly report built from what is already there.',
    points: [
      'Licence and deposit register with renewal reminders',
      'No application step before the agreement is signed',
      'Grievance register and audit log',
    ],
  },
  {
    art: LedgerArt,
    title: 'Every commission claimed',
    headline: 'What each institution owes you, and what it paid.',
    href: '/product/commissions',
    linkLabel: 'How commission tracking works',
    planned: true,
    text: 'A line for every enrolled student from the day they accept. A claim in each institution’s format. A list of what was paid short or not at all.',
    points: [
      'Students with a confirmation of enrolment and no claim, every month',
      'Payments matched to claims',
      'In the Growth plan',
    ],
  },
];

const STEPS: { sketch: JourneySketchName; title: string; text: string }[] = [
  { sketch: 'enquiry', title: 'Enquiry', text: 'Arrives on WhatsApp, Facebook or at the desk.' },
  {
    sketch: 'invite',
    title: 'Invite',
    text: 'The student gets a link, agrees to how their data is used and signs your agreement.',
  },
  {
    sketch: 'documents',
    title: 'Documents',
    text: 'They upload from their phone. The file is checked.',
  },
  {
    sketch: 'application',
    title: 'Application and visa',
    text: 'Every step and deadline tracked against the checklist for that country.',
  },
  {
    sketch: 'enrolment',
    title: 'Enrolment',
    text: 'Commission is tracked until it reaches your bank.',
  },
];

const WILL_NOT = [
  { lead: 'It does not promise visas.', rest: 'Nobody can.' },
  {
    lead: 'It does not write a student’s statement.',
    rest: 'It must be the student’s own words, and universities reject statements that are not.',
  },
  {
    lead: 'It does not decide whether a document is real.',
    rest: 'It shows what differs; your staff decide.',
  },
  {
    lead: 'It does not take money from students.',
    rest: 'They pay your bank; you issue the receipt.',
  },
];

const DATA_POINTS = [
  'Each consultancy’s data is separated from every other’s.',
  'Documents are private files, opened through links that expire within minutes, and every view is logged.',
  'Our staff cannot open your files without your approval, and you see it in your log.',
  'You can export or delete everything.',
];

const TOOLS = [
  {
    href: '/tools/compliance-self-check',
    art: SelfCheckArt,
    audience: 'for owners',
    title: '2083 compliance self-check',
    text: '20 questions. A list of gaps, each with its rule.',
    action: 'Start the check',
  },
  {
    href: '/tools/australia-funds-calculator',
    art: CalculatorArt,
    audience: 'for students and counsellors',
    title: 'Australia funds calculator',
    text: 'Course fee, living costs and travel, in AUD and NPR.',
    action: 'Open the calculator',
  },
  {
    href: '/tools/commission-leak-estimator',
    art: TapeArt,
    audience: 'for owners',
    title: 'Commission at stake',
    text: 'Your own numbers, and where money goes unclaimed.',
    action: 'Work it out',
  },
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
      <section className="hero">
        <div className="wrap">
          <div className="hero-copy">
            <Link href="/customers" className="hero-tag reveal">
              Founding partners wanted in Kathmandu
            </Link>
            <h1 className="display reveal reveal-2">
              <span>
                Every file <Underlined>checked.</Underlined>
              </span>
              <span>Every rule met.</span>
              <span>Every commission claimed.</span>
            </h1>
            <p className="lede reveal reveal-3">
              The office system for study-abroad consultancies. It reads your students’ documents,
              keeps your licence paperwork ready and shows what each university owes you.
            </p>
            <div className="hero-cta reveal reveal-4">
              <ButtonLink href="/demo" arrow>
                Book a demo in Kathmandu
              </ButtonLink>
              <p className="hero-aside hand">
                <HandArrow turn="right" />
                30 minutes, at your office or online
              </p>
            </div>
            <div className="hero-more reveal reveal-4">
              <Link href="/tools/compliance-self-check" className="card-link">
                Check your office against the 2083 rules
              </Link>
            </div>
          </div>
          <DeskScene />
        </div>
      </section>

      <section className="section" aria-labelledby="why-now">
        <div className="wrap">
          <div className="section-head rise">
            <Eyebrow>Why now</Eyebrow>
            <h2 id="why-now" className="heading">
              2026 changed what an office has to <Circled>prove.</Circled>
            </h2>
          </div>
          <div className="pinboard rise">
            <article className="index-card">
              <p className="index-label">the deposit</p>
              <p className="index-figure">{formatNprSpoken(depositMoney.amount_minor)}</p>
              <p className="muted small">
                For each office. Held for the main office and for each branch, and rules that can
                forfeit it.
              </p>
              <div className="index-foot">
                <ConfidenceChip confidence={deposit.confidence} />
              </div>
            </article>
            <article className="index-card">
              <p className="index-label">the refusals</p>
              <p className="index-figure">Evidence Level 3</p>
              <p className="muted small">
                Nepal is at Australia’s highest evidence level, since 8 January 2026. Universities
                are watching every agent’s files.
              </p>
              <div className="index-foot">
                <ConfidenceChip confidence="M" />
                <details>
                  <summary className="fine">Sources</summary>
                  <div className="small">
                    <SourceList sources={packSources('au', ['A8', 'A9'])} />
                  </div>
                </details>
              </div>
            </article>
            <article className="index-card">
              <p className="index-label">the reports</p>
              <p className="index-figure">On request</p>
              <p className="muted small">
                Agreements, receipts and quarterly figures. {reports.rule_en}
              </p>
              <div className="index-foot">
                <ConfidenceChip confidence={reports.confidence} />
              </div>
            </article>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="what-it-does">
        <div className="wrap">
          <div className="section-head rise">
            <Eyebrow>What it does</Eyebrow>
            <h2 id="what-it-does" className="heading">
              Three jobs your office does by hand today.
            </h2>
          </div>
          <div className="chapters">
            {PILLARS.map((pillar, index) => (
              <article key={pillar.title} className="chapter">
                <div className="chapter-copy rise">
                  <p className="chapter-kicker">
                    <span className="chapter-number">{index + 1}</span>
                    {pillar.title}
                    {pillar.planned ? <Chip>Planned for a later release</Chip> : null}
                  </p>
                  <h3 className="heading">{pillar.headline}</h3>
                  <p className="muted">{pillar.text}</p>
                  <Ticks items={pillar.points} />
                  <Link href={pillar.href} className="card-link">
                    {pillar.linkLabel}
                  </Link>
                </div>
                <div className="chapter-art rise">
                  <pillar.art />
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="journey">
        <div className="wrap">
          <div className="section-head rise">
            <Eyebrow>How a student moves through it</Eyebrow>
            <h2 id="journey" className="heading">
              From the first message to the last commission payment.
            </h2>
          </div>
          <div className="journey rise">
            <svg
              className="journey-path"
              viewBox="0 0 1000 120"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path d="M-20 62C30 62 50 76 100 76s130-30 200-30 130 30 200 30 130-30 200-30 130 30 200 30c44 0 62-20 84-40" />
            </svg>
            <span className="journey-plane" aria-hidden="true">
              <PaperPlane />
            </span>
            <ol className="journey-stops">
              {STEPS.map((step, index) => (
                <li key={step.title} className="journey-stop">
                  <span className="journey-mark" aria-hidden="true">
                    <JourneySketch name={step.sketch} />
                  </span>
                  <div className="journey-text">
                    <span className="journey-number" aria-hidden="true">
                      {index + 1}
                    </span>
                    <h3 className="subheading">{step.title}</h3>
                    <p className="small muted">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="team">
        <div className="wrap">
          <div className="section-head rise">
            <Eyebrow>For your team</Eyebrow>
            <h2 id="team" className="heading">
              Each person sees their part.
            </h2>
          </div>
          <div className="rise">
            <RoleTabs />
          </div>
        </div>
      </section>

      <section className="section" aria-label="Limits and data">
        <div className="wrap pair">
          <article className="page-sheet page-sheet-pad rise" aria-labelledby="limits">
            <div className="stack">
              <Eyebrow>What it will not do</Eyebrow>
              <h2 id="limits" className="heading">
                You have heard the opposite from other vendors.
              </h2>
              <p className="muted">A careful owner should know the limits before the features.</p>
            </div>
            <ul className="strikes">
              {WILL_NOT.map((item) => (
                <li key={item.lead}>
                  <HandCross />
                  <span>
                    <strong>{item.lead}</strong> {item.rest}
                  </span>
                </li>
              ))}
            </ul>
          </article>
          <article className="page-sheet page-sheet-plain rise" aria-labelledby="data">
            <div className="stack">
              <Eyebrow>Your students’ data</Eyebrow>
              <h2 id="data" className="heading">
                Passports and bank statements deserve more than a shared drive.
              </h2>
            </div>
            <Ticks items={DATA_POINTS} />
            <Link href="/security" className="card-link">
              Security and data handling
            </Link>
            <div className="log-slip" aria-hidden="true">
              <p className="log-slip-title">Access log</p>
              <ul>
                <li>
                  <span className="mono">14:02</span>
                  <span>Passport opened by the documentation officer</span>
                </li>
                <li>
                  <span className="mono">14:02</span>
                  <span>Link created</span>
                </li>
                <li>
                  <span className="mono">14:06</span>
                  <span>Link expired</span>
                </li>
              </ul>
            </div>
          </article>
        </div>
      </section>

      <section className="section" aria-labelledby="tools">
        <div className="wrap">
          <div className="section-head rise">
            <Eyebrow>Free tools</Eyebrow>
            <h2 id="tools" className="heading">
              Useful on their own. No account needed.
            </h2>
            <p className="lede">They run in your browser and send nothing to us.</p>
          </div>
          <div className="cards cards-3 rise">
            {TOOLS.map((tool) => (
              <Link key={tool.href} href={tool.href} className="card tool-card">
                <tool.art />
                <p className="tool-audience">{tool.audience}</p>
                <h3 className="subheading">{tool.title}</h3>
                <p className="small muted">{tool.text}</p>
                <CardLink>{tool.action}</CardLink>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="section" aria-label="Founding partners and pricing">
        <div className="wrap pair pair-offer">
          <article className="invite rise" aria-labelledby="partners">
            <div className="invite-card">
              <Eyebrow>Founding partners</Eyebrow>
              <h2 id="partners" className="heading">
                We are looking for a small group of consultancies in Kathmandu.
              </h2>
              <p className="muted">
                Help shape the first release. Half price for a year, and a weekly session with the
                people building it.
              </p>
              <p className="fine">
                {BUILD_STATUS} We will publish case studies only with a customer’s permission and
                measured results. Until then, there are none here.
              </p>
              <div className="actions">
                <ButtonLink href="/customers" variant="secondary" arrow>
                  About founding partners
                </ButtonLink>
              </div>
            </div>
          </article>
          <article className="price rise" aria-labelledby="price">
            <div className="price-tag">
              <span className="price-hole" aria-hidden="true" />
              <Eyebrow>Pricing</Eyebrow>
              <h2 id="price" className="price-line">
                <span className="price-from">from</span>
                <strong>{office ? formatMoney(office.nprMonthlyMinor, 'NPR') : ''}</strong>
                <span className="muted">per office per month, to start</span>
              </h2>
              <p className="muted">
                Billed in rupees with a VAT invoice. A 30-day paid pilot, refunded if it does not
                help.
              </p>
              <p className="fine">{PRICING_STATUS.label}: not yet tested with customers.</p>
              <div className="actions">
                <ButtonLink href="/pricing" variant="secondary" arrow>
                  See pricing
                </ButtonLink>
              </div>
            </div>
            <svg className="price-string" viewBox="0 0 120 120" aria-hidden="true">
              <path d="M104 60C86 38 62 46 44 28 30 14 12 14 5 30" />
              <path d="M104 60C82 60 62 86 38 82 20 79 8 66 3 48" />
            </svg>
          </article>
        </div>
      </section>

      <section className="section" aria-labelledby="questions">
        <div className="wrap split">
          <div className="stack rise">
            <Eyebrow>Questions</Eyebrow>
            <h2 id="questions" className="heading">
              What owners ask first.
            </h2>
            <p className="sticky-note">
              Something else? <Link href="/demo">Ask us at a demo</Link>.
            </p>
          </div>
          <div className="faq rise">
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
          <DeskMat
            hand="before you decide"
            title="Bring one student file. See what it finds."
            lede="Book a 30-minute demo at your office in Kathmandu, or online."
          >
            <ButtonLink href="/demo" arrow>
              Book a demo
            </ButtonLink>
            <ButtonLink href="/product" variant="secondary">
              See the product
            </ButtonLink>
          </DeskMat>
        </div>
      </section>
    </>
  );
}
