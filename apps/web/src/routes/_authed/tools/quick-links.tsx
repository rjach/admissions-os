import { can } from '@aos/shared';
import { formatIsoDate, Page, PageHeader, Section } from '@aos/ui';
import { createFileRoute } from '@tanstack/react-router';
import { ExternalLink } from 'lucide-react';
import { PageNoAccess } from '@/components/page-states';
import { RecordList, RecordRow } from '@/components/record-list';
import { toolCrumbs } from '@/components/tools/tool-crumbs';
import { LINK_GROUPS, LINKS_CHECKED_ON } from '@/lib/official-links';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_authed/tools/quick-links')({
  head: () => pageHead('Quick links', 'Tools'),
  component: QuickLinksScreen,
});

function QuickLinksScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const crumbs = toolCrumbs('Quick links');
  if (!can(role, 'tool.read')) return <PageNoAccess crumbs={crumbs} />;
  return (
    <Page crumbs={crumbs} width="narrow">
      <PageHeader
        title="Quick links"
        description={`Official pages. Each opens in a new tab. Addresses checked on ${formatIsoDate(LINKS_CHECKED_ON)}.`}
      />
      <div className="grid gap-8">
        {LINK_GROUPS.map((group) => (
          <Section key={group.country} title={group.country} card={false}>
            <RecordList label={`${group.country} links`}>
              {group.links.map((link) => (
                <RecordRow key={link.url} className="p-0">
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:bg-muted/50 focus-visible:ring-ring flex w-full items-center gap-3 px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-inset"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{link.name}</span>
                      <span className="text-muted-foreground block text-[13px]">
                        {link.description}
                      </span>
                    </span>
                    <ExternalLink
                      aria-hidden="true"
                      className="text-muted-foreground size-4 shrink-0"
                    />
                    <span className="sr-only">Opens in a new tab</span>
                  </a>
                </RecordRow>
              ))}
            </RecordList>
          </Section>
        ))}
      </div>
    </Page>
  );
}
