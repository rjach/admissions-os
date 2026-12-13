import { can } from '@aos/shared';
import { Checkbox, Input, Page, PageHeader } from '@aos/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { PageLoading, PageError, PageNoAccess } from '@/components/page-states';
import { toolCrumbs } from '@/components/tools/tool-crumbs';
import {
  FeeSection,
  OpenSiteButton,
  PackNotice,
  SourcesSection,
} from '@/components/tools/tool-parts';
import { VISA_FEES_PAGE } from '@/lib/official-links';
import { toolReferenceQueryOptions } from '@/lib/tools-api';
import { formatMoney } from '@/lib/money';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_authed/tools/visa-charge')({
  head: () => pageHead('Visa charge', 'Tools'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    if (!can(context.session.role, 'tool.read')) return;
    await context.queryClient.query(toolReferenceQueryOptions());
  },
  pendingComponent: () => (
    <PageLoading
      crumbs={toolCrumbs('Visa charge')}
      label="Loading the visa charge"
      width="narrow"
    />
  ),
  errorComponent: ({ error }) => (
    <PageError crumbs={toolCrumbs('Visa charge')} error={error} width="narrow" />
  ),
  component: VisaChargeScreen,
});

function VisaChargeScreen() {
  const [adults, setAdults] = useState(0);
  const [children, setChildren] = useState(0);
  const [onshore, setOnshore] = useState(false);
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const crumbs = toolCrumbs('Visa charge');
  const allowed = can(role, 'tool.read');
  const { data } = useQuery({ ...toolReferenceQueryOptions(), enabled: allowed });
  if (!allowed) return <PageNoAccess crumbs={crumbs} />;
  if (!data) return <PageLoading crumbs={crumbs} label="Loading the visa charge" width="narrow" />;
  const { visaCharge } = data;
  return (
    <Page crumbs={crumbs} width="narrow">
      <PageHeader
        title="Visa charge"
        description="Standard subclass 500 application charges. Include family only when the published rules allow them. Check special and onshore charges in the official estimator."
        actions={<OpenSiteButton link={VISA_FEES_PAGE} label="Check official fees" />}
      />
      <div className="grid gap-8">
        <PackNotice pack={visaCharge.pack} />
        <FeeSection title="Main applicant" fee={visaCharge.fee} />
        <FeeSection
          title="Additional applicant aged 18 or over"
          fee={visaCharge.adultFee ?? null}
        />
        <FeeSection title="Additional applicant under 18" fee={visaCharge.childFee ?? null} />
        <FeeSection
          title="Additional onshore charge per applicable applicant"
          fee={visaCharge.onshoreFee ?? null}
        />
        {visaCharge.fee && visaCharge.adultFee && visaCharge.childFee && (
          <div className="bg-card rounded-lg p-5 space-y-4">
            <h2 className="font-semibold">Estimated standard first instalment</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                Additional adults
                <Input
                  className="mt-1"
                  type="number"
                  inputMode="numeric"
                  placeholder="0"
                  min="0"
                  max="20"
                  value={adults}
                  onChange={(event) =>
                    setAdults(
                      Math.min(20, Math.max(0, Math.floor(Number(event.target.value) || 0))),
                    )
                  }
                />
              </label>
              <label className="text-sm">
                Children under 18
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
            </div>
            {visaCharge.onshoreFee && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={onshore}
                  onCheckedChange={(checked) => setOnshore(checked === true)}
                />
                Apply the onshore charge to each applicant after checking exemptions
              </label>
            )}
            <p className="text-2xl font-semibold tabular">
              {formatMoney(
                visaCharge.fee.amountMinor +
                  adults * visaCharge.adultFee.amountMinor +
                  children * visaCharge.childFee.amountMinor +
                  (onshore
                    ? (1 + adults + children) * (visaCharge.onshoreFee?.amountMinor ?? 0)
                    : 0),
                'AUD',
              )}
            </p>
          </div>
        )}
        <SourcesSection sources={visaCharge.sources} />
      </div>
    </Page>
  );
}
