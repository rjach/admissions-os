import Link from 'next/link';
import { DeskMat } from '@/components/desk-mat';
import { FigureFact } from '@/components/pack-facts';
import { SharedFoldersArt } from '@/components/page-art';
import { ButtonLink, Eyebrow, Notice, PageHead, Ticks } from '@/components/ui';
import { PLANS } from '@/content/pricing';
import { formatMoney } from '@/lib/format';
import { pageMetadata } from '@/lib/metadata';
import { packFigure } from '@/lib/packs';

export const metadata = pageMetadata('/for/sub-agent-networks');

export default function ForNetworksPage() {
  const network = PLANS.find((plan) => plan.name === 'Network');

  return (
    <>
      <PageHead
        eyebrow="For sub-agent networks"
        title="Clean files from every sub-agent, and the records providers now ask for."
        lede="Your sub-agents’ files arrive complete, consistent and with an audit trail, and you can report on every one of them."
        art={<SharedFoldersArt />}
      >
        <div className="actions">
          <ButtonLink href="/demo" arrow>
            Book an online demo
          </ButtonLink>
        </div>
      </PageHead>

      <section className="section" aria-labelledby="gate">
        <div className="wrap split">
          <div className="stack">
            <Eyebrow>Screening at the gate</Eyebrow>
            <h2 id="gate" className="heading">
              See the mismatch before it reaches the provider.
            </h2>
            <p className="muted">
              Providers judge you on your sub-agents’ files. Each sub-agent submits students and
              documents through a restricted view. Every document is read and compared, and your
              team resolves each finding before the file goes further.
            </p>
          </div>
          <Ticks
            items={[
              'Each sub-agent is a separate organisation, sharing only the students they submit.',
              'Findings name the two documents and the two values. Your staff decide.',
              'Every action is in an audit log you can export.',
            ]}
          />
        </div>
      </section>

      <section className="section" aria-labelledby="reporting">
        <div className="wrap split">
          <div className="stack">
            <Eyebrow>Reporting on sub-agents</Eyebrow>
            <h2 id="reporting" className="heading">
              Providers now report on the agents they use.
            </h2>
            <p className="muted">
              Keep clean records per sub-agent: students submitted, files returned, outcomes and
              commission. Export them when a provider asks.
            </p>
          </div>
          <Ticks
            items={[
              'Per-sub-agent records and exports.',
              'Commission splits, statements and payouts (in a later release).',
              'A conflict-of-interest register you can show a provider (in a later release).',
            ]}
          />
        </div>
      </section>

      <section className="section" aria-labelledby="onshore">
        <div className="wrap two-col">
          <div className="stack-lg">
            <div className="stack">
              <Eyebrow>The onshore transfer rule</Eyebrow>
              <h2 id="onshore" className="heading">
                No commission line for a claim that cannot be paid.
              </h2>
              <p className="muted">
                Providers may not pay commission for recruiting a student already studying in
                Australia, where the acceptance came after the date below. Admissions OS marks those
                lines as not payable and shows the rule.
              </p>
            </div>
            <FigureFact figure={packFigure('au', 'au.commission.onshore_transfer_ban_from')} />
            <Link href="/guides/onshore-transfer-commission-ban" className="card-link">
              Read the guide
            </Link>
          </div>
          <aside>
            <Notice title="Visa advice stays with your registered migration agent" tone="plain">
              <p>
                Admissions OS gives no immigration advice. For Australian organisations, the visa
                stage needs a responsible registered migration agent, and there are no advice
                features anywhere in the product.
              </p>
            </Notice>
          </aside>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <DeskMat
            title={
              network
                ? `Network plan: ${formatMoney(network.usdMonthlyMinor, 'USD')} per branch per month`
                : 'Network plan'
            }
            lede={
              <>
                {network?.usdNote
                  ? `${network.usdNote.charAt(0).toUpperCase()}${network.usdNote.slice(1)}. `
                  : ''}
                Draft prices, not yet tested with customers.
              </>
            }
          >
            <ButtonLink href="/demo" arrow>
              Book a demo
            </ButtonLink>
            <ButtonLink href="/pricing" variant="secondary">
              All plans
            </ButtonLink>
          </DeskMat>
        </div>
      </section>
    </>
  );
}
