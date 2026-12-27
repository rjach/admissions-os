import { can } from '@aos/shared';
import { Page, PageHeader, Section } from '@aos/ui';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { PageLoading, PageNoAccess } from '@/components/page-states';
import { ShowMore } from '@/components/record-list';
import { toolCrumbs } from '@/components/tools/tool-crumbs';
import { PackNotice, SourcesSection } from '@/components/tools/tool-parts';
import { toolReferenceQueryOptions } from '@/lib/tools-api';
import { providerListQueryOptions } from '@/lib/providers-api';
import { pageHead } from '@/lib/page-title';

export const Route = createFileRoute('/_authed/tools/english')({
  head: () => pageHead('English requirement', 'Tools'),
  component: EnglishScreen,
});

function EnglishScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  const allowed = can(role, 'tool.read');
  const canReadProviders = can(role, 'provider.read');
  const { data, isError, refetch } = useQuery({
    ...toolReferenceQueryOptions(),
    enabled: allowed,
  });
  const providers = useInfiniteQuery({
    ...providerListQueryOptions({}),
    enabled: allowed && canReadProviders,
  });
  const crumbs = toolCrumbs('English requirement');
  if (!allowed) return <PageNoAccess crumbs={crumbs} />;
  if (isError)
    return (
      <Page crumbs={crumbs}>
        <p>
          Could not load English requirements.{' '}
          <button onClick={() => void refetch()}>Try again</button>
        </p>
      </Page>
    );
  if (!data)
    return <PageLoading crumbs={crumbs} label="Loading English requirements" width="narrow" />;
  const reference = data.englishScores;
  if (!reference) return <Page crumbs={crumbs}>Scores are unavailable in this country pack.</Page>;
  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="English requirement"
        description="Subclass 500 minimum overall scores. The course provider may require a higher score. Check its own entry requirements separately."
      />
      <div className="grid gap-8">
        <PackNotice pack={reference.pack} />
        {[false, true].map((older) => (
          <Section
            key={String(older)}
            title={
              older
                ? 'Test taken on or before 6 August 2025'
                : 'Test taken on or after 7 August 2025'
            }
          >
            <div className="relative overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="p-3">Test</th>
                    <th className="p-3">Standard</th>
                    <th className="p-3">10 weeks ELICOS, foundation or eligible pathway</th>
                    <th className="p-3">20 weeks ELICOS</th>
                  </tr>
                </thead>
                <tbody>
                  {reference.scores
                    .filter((score) => Boolean(score.testThrough) === older)
                    .map((score) => (
                      <tr key={score.code} className="border-b last:border-0">
                        <th scope="row" className="p-3 font-medium">
                          {score.name}
                        </th>
                        <td className="p-3">{score.standard}</td>
                        <td className="p-3">{score.elicos10OrPathway ?? 'Excluded'}</td>
                        <td className="p-3">{score.elicos20 ?? 'Excluded'}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Section>
        ))}
        <div className="text-muted-foreground grid gap-2 text-sm">
          <p>
            The lower score columns apply only where the accompanying program meets the published
            conditions.
          </p>
          {reference.guidance?.map((rule) => (
            <p key={rule}>{rule}</p>
          ))}
        </div>
        <SourcesSection sources={reference.sources} />
        {canReadProviders && (
          <Section title="Provider minimums entered by your consultancy">
            <div className="grid gap-3 p-5">
              {providers.isLoading && <p className="text-sm">Loading provider requirements…</p>}
              {providers.isError && (
                <p className="text-sm">
                  Could not load provider requirements.{' '}
                  <button onClick={() => void providers.refetch()}>Try again</button>
                </p>
              )}
              {providers.data?.pages
                .flatMap((page) => page.items)
                .filter((provider) => provider.englishMinimum)
                .map((provider) => (
                  <div key={provider.id} className="border-b pb-3 last:border-0">
                    <p className="text-sm font-semibold">
                      <Link to="/providers/$providerId" params={{ providerId: provider.id }}>
                        {provider.name}
                      </Link>
                      : {provider.englishMinimum}
                    </p>
                    {provider.englishMinimumSourceUrl && (
                      <a
                        className="text-primary-ink text-sm underline"
                        href={provider.englishMinimumSourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Provider source (checked {provider.englishMinimumCheckedOn})
                      </a>
                    )}
                  </div>
                ))}
              {!providers.isLoading &&
                !providers.isError &&
                providers.data?.pages
                  .flatMap((page) => page.items)
                  .every((provider) => !provider.englishMinimum) && (
                  <p className="text-sm">No provider English minimums have been entered.</p>
                )}
              <ShowMore {...providers} failedText="Could not load more providers. Try again." />
            </div>
          </Section>
        )}
      </div>
    </Page>
  );
}
