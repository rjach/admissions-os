import { can } from '@aos/shared';
import { DatePicker, Input, Page, PageHeader, Section, Select } from '@aos/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { PageLoading, PageNoAccess } from '@/components/page-states';
import { toolCrumbs } from '@/components/tools/tool-crumbs';
import { FeeSection, PackNotice, SourcesSection } from '@/components/tools/tool-parts';
import { toolReferenceQueryOptions } from '@/lib/tools-api';
import { formatMoney } from '@/lib/money';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_authed/tools/student-visa')({
  head: () => pageHead('Student visa checker', 'Tools'),
  component: StudentVisaScreen,
});

const labels: Record<string, string> = {
  'au.apply.location': 'Applying from Australia',
  'au.apply.onshore_exemptions': 'Possible exemptions',
  'au.family.include': 'Including family',
  'au.family.subsequent': 'Family applying later',
  'au.apply.transition': 'Earlier applications',
};

function StudentVisaScreen() {
  const [location, setLocation] = useState<'outside' | 'inside'>('outside');
  const [currentVisa, setCurrentVisa] = useState<'student' | 'other' | 'unsure'>('unsure');
  const [applicationDate, setApplicationDate] = useState('');
  const [family, setFamily] = useState(false);
  const [partners, setPartners] = useState(0);
  const [children, setChildren] = useState(0);
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const allowed = can(role, 'tool.read');
  const { data, isError, refetch } = useQuery({ ...toolReferenceQueryOptions(), enabled: allowed });
  const crumbs = toolCrumbs('Student visa checker');
  if (!allowed) return <PageNoAccess crumbs={crumbs} />;
  if (isError)
    return (
      <Page crumbs={crumbs}>
        <button onClick={() => void refetch()}>Could not load rules. Try again</button>
      </Page>
    );
  if (!data) return <PageLoading crumbs={crumbs} label="Loading visa rules" width="narrow" />;
  const reference = data.visaRules;
  const locationRule = reference?.rules.find((rule) => rule.code === 'au.apply.location');
  const transitionRule = reference?.rules.find((rule) => rule.code === 'au.apply.transition');
  const earlierApplication = Boolean(
    applicationDate && locationRule?.effectiveFrom && applicationDate < locationRule.effectiveFrom,
  );
  const visibleCodes = new Set([
    'au.apply.location',
    'au.apply.transition',
    ...(location === 'inside' ? ['au.apply.onshore_exemptions'] : []),
    ...(family ? ['au.family.include', 'au.family.subsequent'] : []),
  ]);
  const visibleRules = reference?.rules.filter((rule) => visibleCodes.has(rule.code)) ?? [];
  const funds = reference?.funds;
  const livingCost =
    funds?.student && funds.partner && funds.child
      ? funds.student.amountMinor +
        (family ? partners : 0) * funds.partner.amountMinor +
        (family ? children : 0) * funds.child.amountMinor
      : null;
  return (
    <Page crumbs={crumbs} width="narrow">
      <PageHeader
        title="Student visa checker"
        description="Choose the topics to review for subclass 500. This shows published rules and a living-cost calculation; a person must check which rules and exceptions apply."
      />
      {reference ? (
        <div className="grid gap-6">
          <PackNotice pack={reference.pack} />
          <Section title="Situation to check">
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <label className="text-sm">
                Where would the application be lodged?
                <Select
                  value={location}
                  onChange={setLocation}
                  options={[
                    { value: 'outside', label: 'Outside Australia' },
                    { value: 'inside', label: 'Inside Australia' },
                  ]}
                  aria-label="Where would the application be lodged?"
                />
              </label>
              <label className="text-sm">
                Expected application date
                <DatePicker
                  value={applicationDate}
                  onChange={setApplicationDate}
                  presets={[{ label: 'Today', days: 0 }]}
                />
              </label>
              {location === 'inside' && (
                <label className="text-sm">
                  Current visa
                  <Select
                    value={currentVisa}
                    onChange={setCurrentVisa}
                    options={[
                      { value: 'unsure', label: 'Not recorded or unsure' },
                      { value: 'student', label: 'Current Student visa (subclass 500)' },
                      { value: 'other', label: 'Another current visa' },
                    ]}
                    aria-label="Current visa"
                  />
                </label>
              )}
              <label className="text-sm">
                Family applying with the student?
                <Select
                  value={family ? 'yes' : 'no'}
                  onChange={(value) => setFamily(value === 'yes')}
                  options={[
                    { value: 'no', label: 'No' },
                    { value: 'yes', label: 'Yes, check the exceptions' },
                  ]}
                  aria-label="Family applying with the student?"
                />
              </label>
              {family && (
                <>
                  <label className="text-sm">
                    Partners
                    <Input
                      className="mt-1"
                      type="number"
                      inputMode="numeric"
                      placeholder="0"
                      min="0"
                      max="20"
                      value={partners}
                      onChange={(event) =>
                        setPartners(
                          Math.min(20, Math.max(0, Math.floor(Number(event.target.value) || 0))),
                        )
                      }
                    />
                  </label>
                  <label className="text-sm">
                    Children
                    <Input
                      className="mt-1"
                      type="number"
                      inputMode="numeric"
                      placeholder="0"
                      min="0"
                      max="20"
                      value={children}
                      onChange={(event) =>
                        setChildren(
                          Math.min(20, Math.max(0, Math.floor(Number(event.target.value) || 0))),
                        )
                      }
                    />
                  </label>
                </>
              )}
            </div>
          </Section>
          <Section title="Location rule for this situation">
            <div className="grid gap-2 p-5 text-sm">
              {!applicationDate ? (
                <p>Enter the expected application date to choose the applicable rule period.</p>
              ) : earlierApplication ? (
                <p>{transitionRule?.text ?? 'The earlier rule period needs a separate review.'}</p>
              ) : location === 'outside' ? (
                <p>
                  The onshore restriction below does not determine an application lodged outside
                  Australia. Check the official subclass 500 requirements.
                </p>
              ) : currentVisa === 'student' ? (
                <p>
                  {locationRule?.text ??
                    'The current Student visa rule is unavailable in this pack.'}
                </p>
              ) : currentVisa === 'other' ? (
                <p>
                  The published rule also restricts holders of certain other visas. This pack does
                  not enumerate those visas; check the official page for the current visa class.
                </p>
              ) : (
                <p>
                  Record the current visa class before deciding whether an application from inside
                  Australia is allowed.
                </p>
              )}
              {location === 'inside' && !earlierApplication && currentVisa === 'student' && (
                <p>
                  Review every listed exemption with the official source. This tool does not decide
                  whether one applies.
                </p>
              )}
            </div>
          </Section>
          <p className="text-sm">
            The rules below require a person to confirm the student's current visa, application
            date, family exception and any onshore exemption. This checker does not determine
            eligibility.
          </p>
          {visibleRules.map((rule) => (
            <Section key={rule.code} title={labels[rule.code] ?? rule.code}>
              <div className="space-y-2 p-5 text-sm">
                <p>{rule.text}</p>
                {rule.effectiveFrom && (
                  <p className="text-muted-foreground">Effective from {rule.effectiveFrom}</p>
                )}
              </div>
              <div className="p-5 pt-0">
                <SourcesSection sources={rule.sources} />
              </div>
            </Section>
          ))}
          {reference.funds && (
            <Section title="Living costs to show for one year">
              {livingCost !== null && (
                <p className="px-5 pt-5 text-xl font-semibold">
                  {formatMoney(livingCost, 'AUD')} for the people entered above
                </p>
              )}
              <div className="grid gap-4 p-5 sm:grid-cols-3">
                <FeeSection title="Student" fee={reference.funds.student} />
                <FeeSection title="Partner" fee={reference.funds.partner} />
                <FeeSection title="Each child" fee={reference.funds.child} />
              </div>
              <p className="px-5 pb-4 text-sm">
                Tuition, travel and school fees for school-age dependants also need to be
                considered. Family amounts apply only if a family member can be included. The case
                funds worksheet compares these with the evidence on file.
              </p>
              <div className="px-5 pb-5">
                <SourcesSection sources={reference.funds.sources} />
              </div>
            </Section>
          )}
        </div>
      ) : (
        <p>Rules are unavailable in this country pack.</p>
      )}
    </Page>
  );
}
