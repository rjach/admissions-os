import Link from 'next/link';
import { CabinetArt } from '@/components/page-art';
import { Eyebrow, Notice, PageHead, Ticks } from '@/components/ui';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata('/security');

/** From docs/08-security-soc2.md and what the foundation already does (docs/10-roadmap.md). */
const CONTROLS = [
  {
    title: 'Each consultancy’s data stays its own',
    text: 'Every database call is limited to one consultancy and every result is checked before it is returned. Tests run against a real database on every change to prove one consultancy cannot read, change or delete another’s records.',
  },
  {
    title: 'Two-factor sign-in for every staff member',
    text: 'Mandatory, with no way for anyone to switch it off. Sessions end when someone is deactivated or their role changes.',
  },
  {
    title: 'Documents are private files',
    text: 'Stored as private files, never public. Each view uses a link that expires within five minutes, and is logged. Document links are never emailed or stored.',
  },
  {
    title: 'Every upload is checked before use',
    text: 'The real file type is read from its contents, and size and page count are checked. A malware scan must pass before a file leaves quarantine. If the check fails or cannot finish, the file stays in quarantine.',
  },
  {
    title: 'An audit log you can read',
    text: 'Sign-ins, permission changes, views of sensitive records, exports and approvals, written in the same step as the change. You can view and export your own log.',
  },
  {
    title: 'No personal data in logs or error reports',
    text: 'Logs carry IDs, not values. Error reports are reduced to the error type and code before they leave our servers. A test proves a seeded passport number reaches neither.',
  },
  {
    title: 'Our staff have no standing access',
    text: 'Our back office manages accounts and cannot open student data. Support access needs your approval, is limited in time, and appears in your audit log.',
  },
  {
    title: 'AI under the same rules',
    text: 'Only the fields a feature needs are sent, for one student at a time. Your data is never used to train a model. Every AI feature can be turned off.',
  },
];

const SITE_FACTS = [
  'No cookies, analytics, advertising or third-party scripts.',
  'Fonts and images served from this site.',
  'A Content-Security-Policy that allows only our own scripts, with a fresh nonce on every page.',
  'Free tools run in your browser. What you type into them is not sent to us.',
];

export default function SecurityPage() {
  return (
    <>
      <PageHead
        eyebrow="Security and data handling"
        title="We hold passports and bank statements. We treat that as the whole job."
        lede="Admissions OS is built for the documents of young people and their families. Here is what protects them, in plain words."
        art={<CabinetArt />}
      />

      <section className="section" aria-labelledby="controls">
        <div className="wrap stack-lg">
          <div className="section-head">
            <Eyebrow>Controls</Eyebrow>
            <h2 id="controls" className="heading">
              What is built today.
            </h2>
          </div>
          <div className="cards cards-2">
            {CONTROLS.map((control) => (
              <article key={control.title} className="card">
                <h3 className="subheading">{control.title}</h3>
                <p className="small muted">{control.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap two-col">
          <div className="stack-lg">
            <div className="stack">
              <Eyebrow>Standards</Eyebrow>
              <h2 className="heading">Built to SOC 2 controls. No audit report yet.</h2>
              <p className="muted">
                SOC 2 is a report an auditor writes after testing controls over time. We are
                building to its Security, Confidentiality and Availability criteria so the audit can
                follow. We will say “SOC 2 audit in progress” only when one is.
              </p>
            </div>
            <div className="stack">
              <Eyebrow>Where data is kept</Eyebrow>
              <p className="muted">
                The services we use and where each runs are listed on the{' '}
                <Link href="/legal/subprocessors">subprocessors page</Link>. Some regions are still
                being confirmed, and will be before any customer’s data is stored.
              </p>
            </div>
            <div className="stack">
              <Eyebrow>This website</Eyebrow>
              <Ticks items={SITE_FACTS} />
            </div>
          </div>
          <aside>
            <div className="aside-box" id="report">
              <h2 className="subheading">Report a vulnerability</h2>
              <p className="small muted">
                A reporting address will be published here before launch. We will acknowledge each
                report within 3 working days, and give our plan within 10.
              </p>
              <p className="small muted">
                Use synthetic data only. Never send us a real person’s documents or details.
              </p>
              <Notice title="Safe harbour" tone="plain">
                <p>
                  We will not take legal action against good-faith research that avoids privacy
                  violations and disruption, and gives us reasonable time to fix the issue.
                </p>
              </Notice>
            </div>
          </aside>
        </div>
      </section>
    </>
  );
}
