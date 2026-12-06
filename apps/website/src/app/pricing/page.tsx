import { ButtonLink, Chip, Eyebrow, Notice, PageHead, Ticks } from '@/components/ui';
import {
  FOUNDING_PARTNER_OFFER,
  PILOT_TERMS,
  PLANS,
  PRICING_EXTRAS,
  PRICING_FAQ,
  PRICING_NEVER,
  PRICING_STATUS,
} from '@/content/pricing';
import { formatMoney } from '@/lib/format';
import { pageMetadata } from '@/lib/metadata';

export const metadata = pageMetadata('/pricing');

export default function PricingPage() {
  return (
    <>
      <PageHead
        eyebrow="Pricing"
        title="Per office. Never per visa."
        lede="One price for each office, with staff seats included, so nobody shares a login. Rupee prices for Nepal; dollar prices elsewhere."
      >
        <Notice title={PRICING_STATUS.label}>
          <p>{PRICING_STATUS.text}</p>
        </Notice>
      </PageHead>

      <section className="section" aria-labelledby="nepal-plans">
        <div className="wrap stack-lg">
          <div className="section-head">
            <Eyebrow>Nepal</Eyebrow>
            <h2 id="nepal-plans" className="heading">
              In rupees, per office, per month, before VAT.
            </h2>
          </div>
          <div className="plans">
            {PLANS.map((plan) => (
              <article
                key={plan.name}
                className={`plan${plan.featured ? ' plan-featured' : ''}`}
                aria-labelledby={`plan-${plan.name}`}
              >
                <div className="stack">
                  <h3 id={`plan-${plan.name}`} className="heading">
                    {plan.name}
                  </h3>
                  <p className="small muted">{plan.for}</p>
                </div>
                <p className="plan-price">
                  <strong>{formatMoney(plan.nprMonthlyMinor, 'NPR')}</strong>
                  <span className="small muted">per office per month</span>
                </p>
                <p className="fine">
                  Outside Nepal: {formatMoney(plan.usdMonthlyMinor, 'USD')} per office per month
                  {plan.usdNote ? `, ${plan.usdNote}` : ''}.
                </p>
                <Ticks items={plan.includes} />
                <ButtonLink href="/demo" variant={plan.featured ? 'primary' : 'secondary'}>
                  Talk to us about {plan.name}
                </ButtonLink>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap split">
          <div className="stack">
            <Eyebrow>Extras</Eyebrow>
            <Ticks items={PRICING_EXTRAS} />
          </div>
          <div className="stack">
            <Eyebrow>We never charge</Eyebrow>
            <Ticks items={PRICING_NEVER} negative />
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap split">
          <div className="stack">
            <Chip tone="accent">First 10 consultancies</Chip>
            <h2 className="heading">{FOUNDING_PARTNER_OFFER.title}</h2>
            <p className="muted">{FOUNDING_PARTNER_OFFER.text}</p>
          </div>
          <div className="stack">
            <Eyebrow>Pilot</Eyebrow>
            <p className="muted">{PILOT_TERMS}</p>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="pricing-questions">
        <div className="wrap split">
          <h2 id="pricing-questions" className="heading">
            Questions about price
          </h2>
          <div className="faq">
            {PRICING_FAQ.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
