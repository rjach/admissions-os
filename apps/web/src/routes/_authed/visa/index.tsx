import { can, type VisaStages } from '@aos/shared';
import {
  Badge,
  buttonVariants,
  Crumb,
  formatIsoDate,
  Page,
  PageHeader,
  Skeleton,
  todayIso,
} from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { HeaderSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { NoRecordsState } from '@/components/states';
import { VisaBoard } from '@/components/visa/visa-board';
import { DESTINATION_LABELS } from '@/lib/labels';
import { visaStagesQueryOptions } from '@/lib/visa-api';
import { pageHead } from '@/lib/page-title';

const crumbs = <Crumb current>Visa</Crumb>;
const SKELETON_COLUMNS = 4;

/** `/visa`: every visa case the person may see, by stage, with stage names from the pack. */
export const Route = createFileRoute('/_authed/visa/')({
  head: () => pageHead('Visa'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    if (!can(context.session.role, 'visa.read')) return;
    await context.queryClient.query(visaStagesQueryOptions('AU'));
  },
  pendingComponent: BoardSkeleton,
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} width="wide" />,
  component: VisaScreen,
});

function BoardSkeleton() {
  return (
    <Page crumbs={crumbs} width="wide">
      <HeaderSkeleton />
      <div role="status" aria-label="Loading visa cases" className="flex gap-3 overflow-hidden">
        {Array.from({ length: SKELETON_COLUMNS }, (_, index) => (
          <Skeleton key={index} className="h-72 w-64 shrink-0 rounded-lg" />
        ))}
      </div>
    </Page>
  );
}

function VisaScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'visa.read')) return <PageNoAccess crumbs={crumbs} />;
  return <VisaBody canOpenApplications={can(role, 'application.read')} />;
}

function VisaBody({ canOpenApplications }: { canOpenApplications: boolean }) {
  const { data: stages } = useSuspenseQuery(visaStagesQueryOptions('AU'));
  const total = stages.stages.reduce((sum, stage) => sum + stage.count, 0);

  return (
    <Page crumbs={crumbs} width="wide">
      <PageHeader
        title="Visa"
        description="Each visa case by stage, from CoE to decision. Lodgement happens in ImmiAccount; the date and reference are recorded here."
        meta={<PackNote stages={stages} />}
      />
      {total === 0 ? (
        <NoRecordsState
          title="No visa cases yet"
          description="A visa case opens from an application whose CoE is issued. Open one from that application’s page."
          action={
            canOpenApplications ? (
              <Link
                to="/applications"
                className={buttonVariants({ variant: 'secondary', size: 'sm' })}
              >
                Open applications
              </Link>
            ) : undefined
          }
        />
      ) : (
        <VisaBoard columns={stages.stages} />
      )}
    </Page>
  );
}

/** Where the stage names came from, and the pack's review date (country-rules-and-research.md). */
function PackNote({ stages }: { stages: VisaStages }) {
  const { pack } = stages;
  const pastReview = pack.nextReview < todayIso();
  return (
    <>
      <span>
        {`Stages from the ${DESTINATION_LABELS[stages.destinationCountry]} pack, version ${pack.version}. Next review ${formatIsoDate(pack.nextReview)}.`}
      </span>
      {pastReview ? (
        <Badge tone="warning" dot>
          Pack past its review date
        </Badge>
      ) : null}
    </>
  );
}
