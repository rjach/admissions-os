import { can } from '@aos/shared';
import { Page, PageHeader, Section } from '@aos/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { RecordList, RecordRow } from '@/components/record-list';
import { toolCrumbs } from '@/components/tools/tool-crumbs';
import {
  FeeSection,
  OpenSiteButton,
  PackNotice,
  SourcesSection,
} from '@/components/tools/tool-parts';
import { NOC_PORTAL } from '@/lib/official-links';
import { toolReferenceQueryOptions } from '@/lib/tools-api';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_authed/tools/noc')({
  head: () => pageHead('NOC checklist', 'Tools'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    if (!can(context.session.role, 'tool.read')) return;
    await context.queryClient.query(toolReferenceQueryOptions());
  },
  pendingComponent: () => (
    <ListPageSkeleton crumbs={toolCrumbs('NOC checklist')} label="Loading the NOC checklist" />
  ),
  errorComponent: ({ error }) => (
    <PageError crumbs={toolCrumbs('NOC checklist')} error={error} width="narrow" />
  ),
  component: NocScreen,
});

function NocScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const crumbs = toolCrumbs('NOC checklist');
  const allowed = can(role, 'tool.read');
  const { data } = useQuery({ ...toolReferenceQueryOptions(), enabled: allowed });
  if (!allowed) return <PageNoAccess crumbs={crumbs} />;
  if (!data) return <ListPageSkeleton crumbs={crumbs} label="Loading the NOC checklist" />;
  const { noc } = data;
  return (
    <Page crumbs={crumbs} width="narrow">
      <PageHeader
        title="NOC checklist"
        description="What to bring for a No Objection Certificate. To track one student's documents, open their record."
        actions={<OpenSiteButton link={NOC_PORTAL} label="Open NOC portal" />}
      />
      <div className="grid gap-8">
        <PackNotice pack={noc.pack} />
        <Section title="Documents to bring" card={false}>
          <RecordList label="Documents to bring">
            {noc.documents.map((document) => (
              <RecordRow key={document.documentType}>
                <div className="min-w-0">
                  <p className="text-sm font-medium">{document.name}</p>
                  {document.onlyWhen ? (
                    <p className="text-muted-foreground text-[13px]">{document.onlyWhen}</p>
                  ) : null}
                </div>
              </RecordRow>
            ))}
          </RecordList>
        </Section>
        <FeeSection title="NOC fee" fee={noc.fee} />
        <SourcesSection sources={noc.sources} />
      </div>
    </Page>
  );
}
