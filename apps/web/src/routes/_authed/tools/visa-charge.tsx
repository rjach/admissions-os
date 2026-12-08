import { can } from '@aos/shared';
import { Page, PageHeader } from '@aos/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { FormPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { toolCrumbs } from '@/components/tools/tool-crumbs';
import {
  FeeSection,
  OpenSiteButton,
  PackNotice,
  SourcesSection,
} from '@/components/tools/tool-parts';
import { VISA_FEES_PAGE } from '@/lib/official-links';
import { toolReferenceQueryOptions } from '@/lib/tools-api';

export const Route = createFileRoute('/_authed/tools/visa-charge')({
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    if (!can(context.session.role, 'tool.read')) return;
    await context.queryClient.query(toolReferenceQueryOptions());
  },
  pendingComponent: () => (
    <FormPageSkeleton crumbs={toolCrumbs('Visa charge')} label="Loading the visa charge" />
  ),
  errorComponent: ({ error }) => (
    <PageError crumbs={toolCrumbs('Visa charge')} error={error} width="narrow" />
  ),
  component: VisaChargeScreen,
});

function VisaChargeScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const crumbs = toolCrumbs('Visa charge');
  const allowed = can(role, 'tool.read');
  const { data } = useQuery({ ...toolReferenceQueryOptions(), enabled: allowed });
  if (!allowed) return <PageNoAccess crumbs={crumbs} />;
  if (!data) return <FormPageSkeleton crumbs={crumbs} label="Loading the visa charge" />;
  const { visaCharge } = data;
  return (
    <Page crumbs={crumbs} width="narrow">
      <PageHeader
        title="Visa charge"
        description="The student visa (subclass 500) application charge for the main applicant. Charges for family members are not in our information yet."
        actions={<OpenSiteButton link={VISA_FEES_PAGE} label="Check official fees" />}
      />
      <div className="grid gap-8">
        <PackNotice pack={visaCharge.pack} />
        <FeeSection title="Main applicant" fee={visaCharge.fee} />
        <SourcesSection sources={visaCharge.sources} />
      </div>
    </Page>
  );
}
