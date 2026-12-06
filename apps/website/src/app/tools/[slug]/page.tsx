import { type Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { type ReactNode } from 'react';
import { FigureFact, PackStatus, RuleFact } from '@/components/pack-facts';
import { CommissionEstimator } from '@/components/tools/commission-estimator';
import { FundsCalculator } from '@/components/tools/funds-calculator';
import { GsSelfReview } from '@/components/tools/gs-self-review';
import { SelfCheckTool, type RuleSummary } from '@/components/tools/self-check-tool';
import { ButtonLink, Eyebrow, Notice, Ticks } from '@/components/ui';
import { TOOLS } from '@/content/tools';
import { formatDate } from '@/lib/format';
import { pageMetadata } from '@/lib/metadata';
import { packCount, packFigure, packMoney, packRule, packRules, type PackCode } from '@/lib/packs';

interface Props {
  params: Promise<{ slug: string }>;
}

const AVAILABLE = TOOLS.filter((tool) => tool.available);

export function generateStaticParams() {
  return AVAILABLE.map((tool) => ({ slug: tool.slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return AVAILABLE.some((tool) => tool.slug === slug) ? pageMetadata(`/tools/${slug}`) : {};
}

const CONFIDENCE_WORDS = { H: 'High confidence', M: 'Medium confidence', L: 'Low confidence' };

function selfCheckRules(): Record<string, RuleSummary> {
  return Object.fromEntries(
    packRules('np').map((rule) => [
      rule.code,
      {
        code: rule.code,
        text: rule.rule_en,
        confidenceLabel: `${CONFIDENCE_WORDS[rule.confidence]}, checked on ${formatDate(rule.retrieved_on)}.`,
      },
    ]),
  );
}

interface ToolView {
  title: string;
  lede: string;
  pack?: PackCode;
  tool: ReactNode;
  facts?: ReactNode;
  next: { text: string; href: string; label: string };
}

function selfCheckView(): ToolView {
  return {
    title: 'Is your office ready for the 2083 rules?',
    lede: 'Twenty yes or no questions, grouped by the regulations. Each “No” or “Not sure” lists what the rule asks for. Answers stay on this page.',
    pack: 'np',
    tool: <SelfCheckTool rules={selfCheckRules()} />,
    next: {
      text: 'See how the compliance board keeps this ready every day.',
      href: '/demo',
      label: 'Book a demo',
    },
  };
}

function fundsView(): ToolView {
  const livingCosts = {
    student: packMoney('au', 'au.living.student'),
    partner: packMoney('au', 'au.living.partner'),
    child: packMoney('au', 'au.living.child'),
  };
  return {
    title: 'Australia funds calculator',
    lede: 'Adds the first-year course fee, the yearly living costs from our Australia pack and your travel estimate. Shows the total in AUD, and in rupees at a rate you enter.',
    pack: 'au',
    tool: (
      <FundsCalculator
        livingCosts={{
          student: {
            amountMinor: livingCosts.student.amount_minor,
            currency: livingCosts.student.currency,
          },
          partner: {
            amountMinor: livingCosts.partner.amount_minor,
            currency: livingCosts.partner.currency,
          },
          child: {
            amountMinor: livingCosts.child.amount_minor,
            currency: livingCosts.child.currency,
          },
        }}
      />
    ),
    facts: (
      <>
        <FigureFact figure={packFigure('au', 'au.living.student')} />
        <FigureFact figure={packFigure('au', 'au.living.partner')} />
        <FigureFact figure={packFigure('au', 'au.living.child')} />
        <RuleFact rule={packRule('au', 'au.family.include')} />
      </>
    ),
    next: {
      text: 'Ask your consultancy for your written agreement and a receipt for every payment.',
      href: '/tools/consultancy-checklist',
      label: 'What your consultancy must give you',
    },
  };
}

function commissionView(): ToolView {
  return {
    title: 'Commission at stake',
    lede: 'Students enrolled, average tuition and your average rate give the commission at stake each year. Then a checklist of where money commonly goes unclaimed.',
    tool: <CommissionEstimator />,
    next: {
      text: 'See how commission tracking lists every student with no claim, every month.',
      href: '/product/commissions',
      label: 'How commissions work',
    },
  };
}

function gsView(): ToolView {
  return {
    title: 'Genuine Student answer self-review',
    lede: 'Count the words in one answer against the limit, then read it again with five questions. Nothing is written for you, and nothing is sent.',
    pack: 'au',
    tool: <GsSelfReview wordLimit={packCount('au', 'au.gs.word_limit')} />,
    facts: <FigureFact figure={packFigure('au', 'au.gs.word_limit')} per=" per answer" />,
    next: {
      text: 'Your answers must be your own words. A counsellor can tell you which documents support each claim.',
      href: '/tools/consultancy-checklist',
      label: 'What your consultancy must give you',
    },
  };
}

function consultancyChecklistView(): ToolView {
  const rules = [
    'np.licence',
    'np.agreement',
    'np.fee-channel',
    'np.fee-publication',
    'np.grievance',
  ];
  return {
    title: 'Is my consultancy doing it right?',
    lede: 'What a licensed consultancy in Nepal must give you, as the 2083 regulations are reported. Print it and take it with you.',
    pack: 'np',
    tool: (
      <div className="stack-lg">
        <Ticks
          items={[
            'Its licence number. Ask for it. The Ministry of Education licenses consultancies, and each office needs its own licence.',
            'A written agreement before any service, stating the fee, admission conditions, the institution, scholarships, all costs and the refund policy.',
            'A receipt for every payment. Fees are paid by bank or digital channel, never in cash.',
            'A published fee schedule. The same service has the same fee for every student.',
            'A way to raise a complaint, including after you have gone abroad.',
          ]}
        />
        <div className="actions no-print">
          <ButtonLink href="#rules" variant="secondary">
            The rules behind each item
          </ButtonLink>
        </div>
      </div>
    ),
    facts: (
      <div id="rules">
        {rules.map((code) => (
          <RuleFact key={code} rule={packRule('np', code)} />
        ))}
      </div>
    ),
    next: {
      text: 'Run a consultancy? Check your own office against the same rules.',
      href: '/tools/compliance-self-check',
      label: 'Take the self-check',
    },
  };
}

const VIEWS: Record<string, () => ToolView> = {
  'compliance-self-check': selfCheckView,
  'australia-funds-calculator': fundsView,
  'commission-leak-estimator': commissionView,
  'gs-answer-self-review': gsView,
  'consultancy-checklist': consultancyChecklistView,
};

export default async function ToolPage({ params }: Props) {
  const { slug } = await params;
  const buildView = VIEWS[slug];
  if (!buildView) notFound();
  const view = buildView();

  return (
    <>
      <header className="page-head ruled">
        <div className="wrap">
          <Eyebrow>
            <Link href="/tools">Free tools</Link>
          </Eyebrow>
          <h1 className="title">{view.title}</h1>
          <p className="lede">{view.lede}</p>
          <p className="print-only fine">By Admissions OS</p>
        </div>
      </header>
      <section className="section">
        <div className="wrap stack-lg">
          {view.pack ? <PackStatus pack={view.pack} /> : null}
          {view.tool}
        </div>
      </section>
      {view.facts ? (
        <section className="section" aria-labelledby="facts">
          <div className="wrap stack-lg">
            <div className="section-head">
              <Eyebrow>Where the figures come from</Eyebrow>
              <h2 id="facts" className="heading">
                Sources and checked-on dates
              </h2>
            </div>
            <div>{view.facts}</div>
          </div>
        </section>
      ) : null}
      <section className="section no-print">
        <div className="wrap">
          <Notice title="Next step" tone="plain">
            <p>{view.next.text}</p>
            <p>
              <Link href={view.next.href}>{view.next.label}</Link>
            </p>
          </Notice>
        </div>
      </section>
    </>
  );
}
