import { can, type Provider, type RegistrationCheck, type Role } from '@aos/shared';
import {
  Badge,
  Button,
  buttonVariants,
  Crumb,
  DescriptionList,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  formatIsoDate,
  ListSkeleton,
  Page,
  PageHeader,
  Section,
  Skeleton,
} from '@aos/ui';
import { useInfiniteQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  ClipboardCheck,
  ExternalLink,
  MoreHorizontal,
  PencilLine,
} from 'lucide-react';
import { useState } from 'react';
import { ProviderGateList } from '@/components/applications/application-refusal';
import { HeaderSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import {
  ArchiveProviderDialog,
  EditProviderDialog,
  RecordCheckDialog,
} from '@/components/providers/provider-dialogs';
import { ProviderGateBadge } from '@/components/providers/provider-gate-badge';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState, RecordNotFoundState } from '@/components/states';
import { ApiError } from '@/lib/api-client';
import { PROVIDER_CHANNEL_LABELS, REGISTRATION_STATUS_LABELS } from '@/lib/application-labels';
import { formatDateTime } from '@/lib/format';
import { DESTINATION_LABELS } from '@/lib/labels';
import { providerQueryOptions, registrationChecksQueryOptions } from '@/lib/providers-api';
import { pageHead } from '@/lib/page-title';

const providersCrumb = (
  <Crumb>
    <Link to="/providers">Providers</Link>
  </Crumb>
);
const loadingCrumbs = (
  <>
    {providersCrumb}
    <Crumb current>Provider</Crumb>
  </>
);

const NOT_RECORDED = 'Not recorded';
const LINK_CLASS = 'text-primary-ink inline-flex items-center gap-1 hover:underline';

/** `/providers/[id]`: one provider, whether it can take applications, and why not. */
export const Route = createFileRoute('/_authed/providers/$providerId')({
  head: () => pageHead('Provider'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'provider.read')) return;
    await context.queryClient.query(providerQueryOptions(params.providerId));
  },
  pendingComponent: () => (
    <Page crumbs={loadingCrumbs}>
      <HeaderSkeleton />
      <div className="grid gap-8 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-lg" />
        <Skeleton className="h-64 rounded-lg" />
      </div>
    </Page>
  ),
  errorComponent: ProviderError,
  component: ProviderScreen,
});

function ProviderError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'not_found') {
    return (
      <Page crumbs={loadingCrumbs}>
        <RecordNotFoundState
          title="This provider is not available"
          description="It does not exist, or it belongs to another organisation."
          action={
            <Link to="/providers" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              Back to providers
            </Link>
          }
        />
      </Page>
    );
  }
  return <PageError crumbs={loadingCrumbs} error={error} />;
}

function ProviderScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'provider.read')) return <PageNoAccess crumbs={loadingCrumbs} />;
  return <ProviderBody role={role} />;
}

type ProviderDialog = 'edit' | 'check' | 'archive' | null;

function ProviderBody({ role }: { role: Role }) {
  const { providerId } = Route.useParams();
  const { data: provider } = useSuspenseQuery(providerQueryOptions(providerId));
  const [dialog, setDialog] = useState<ProviderDialog>(null);
  const close = () => setDialog(null);
  const canManage = can(role, 'provider.manage');

  return (
    <Page
      crumbs={
        <>
          {providersCrumb}
          <Crumb current>{provider.name}</Crumb>
        </>
      }
    >
      <PageHeader
        title={provider.name}
        meta={
          <>
            <ProviderGateBadge gates={provider.gates} archived={provider.archived} />
            <span>{DESTINATION_LABELS[provider.destinationCountry]}</span>
            <span>{PROVIDER_CHANNEL_LABELS[provider.channel]}</span>
          </>
        }
        actions={canManage ? <ManageActions provider={provider} onChoose={setDialog} /> : null}
      />
      <div className="grid gap-8 lg:grid-cols-2">
        <div className="grid content-start gap-8">
          <GateSection provider={provider} />
          <Section title="Details">
            <DescriptionList items={detailsOf(provider)} />
          </Section>
        </div>
        <div className="grid content-start gap-8">
          <CurrentCheck provider={provider} />
          <CheckHistory providerId={provider.id} />
        </div>
      </div>
      {dialog === 'edit' ? <EditProviderDialog provider={provider} onClose={close} /> : null}
      {dialog === 'check' ? <RecordCheckDialog provider={provider} onClose={close} /> : null}
      {dialog === 'archive' ? <ArchiveProviderDialog provider={provider} onClose={close} /> : null}
    </Page>
  );
}

function ManageActions({
  provider,
  onChoose,
}: {
  provider: Provider;
  onChoose: (dialog: ProviderDialog) => void;
}) {
  return (
    <>
      <Button onClick={() => onChoose('check')}>
        <ClipboardCheck aria-hidden="true" />
        Record a registration check
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="quiet" size="icon" aria-label={`Manage ${provider.name}`}>
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onChoose('edit')}>
            <PencilLine aria-hidden="true" />
            Edit details
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onChoose('archive')}>
            {provider.archived ? (
              <ArchiveRestore aria-hidden="true" />
            ) : (
              <Archive aria-hidden="true" />
            )}
            {provider.archived ? 'Restore' : 'Archive'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

function GateSection({ provider }: { provider: Provider }) {
  const applicationsLink = (
    <Link
      to="/applications"
      search={{ providerId: provider.id }}
      className={`${LINK_CLASS} text-[13px] font-medium`}
    >
      See applications to this provider
      <ArrowRight aria-hidden="true" className="size-3.5" />
    </Link>
  );
  return (
    <Section
      title="Applications"
      description="Checked again each time an application is started or recorded as submitted."
    >
      <div className="grid gap-3 p-4">
        {provider.gates.length === 0 ? (
          <p className="text-[13px]">
            Applications can be started and submitted today: a current registration check and an
            agreement in force are recorded.
          </p>
        ) : (
          <ProviderGateList gates={provider.gates} providerId={provider.id} showLink={false} />
        )}
        {applicationsLink}
      </div>
    </Section>
  );
}

function agreementOf(provider: Provider): string {
  if (!provider.agreementStartsOn) return NOT_RECORDED;
  const starts = formatIsoDate(provider.agreementStartsOn);
  return provider.agreementEndsOn
    ? `${starts} to ${formatIsoDate(provider.agreementEndsOn)}`
    : `From ${starts}, no end date`;
}

function detailsOf(provider: Provider) {
  return [
    { label: 'Destination', value: DESTINATION_LABELS[provider.destinationCountry] },
    { label: 'How you work with them', value: PROVIDER_CHANNEL_LABELS[provider.channel] },
    ...(provider.aggregatorName ? [{ label: 'Aggregator', value: provider.aggregatorName }] : []),
    { label: 'Agreement', value: agreementOf(provider) },
    {
      label: 'Portal',
      value: provider.portalUrl ? (
        <a
          href={provider.portalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={`${LINK_CLASS} break-all`}
        >
          {provider.portalUrl}
          <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
        </a>
      ) : (
        NOT_RECORDED
      ),
    },
    { label: 'Allocation note', value: provider.allocationNote ?? NOT_RECORDED },
    { label: 'English minimum', value: provider.englishMinimum ?? NOT_RECORDED },
    ...(provider.englishMinimumSourceUrl
      ? [
          {
            label: 'English minimum source',
            value: (
              <a
                href={provider.englishMinimumSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={LINK_CLASS}
              >
                {provider.englishMinimumSourceUrl}
              </a>
            ),
          },
        ]
      : []),
    ...(provider.englishMinimumCheckedOn
      ? [
          {
            label: 'English minimum checked',
            value: formatIsoDate(provider.englishMinimumCheckedOn),
          },
        ]
      : []),
  ];
}

function checkItems(check: RegistrationCheck) {
  return [
    { label: 'Register said', value: REGISTRATION_STATUS_LABELS[check.status] },
    { label: 'Registration code', value: check.registrationCode ?? NOT_RECORDED },
    { label: 'Read on', value: formatIsoDate(check.checkedOn) },
    {
      label: 'Register page',
      value: (
        <a
          href={check.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={`${LINK_CLASS} break-all`}
        >
          {check.sourceUrl}
          <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
        </a>
      ),
    },
    { label: 'Recorded by', value: check.recordedBy?.name ?? 'A former colleague' },
    ...(check.note ? [{ label: 'Note', value: check.note }] : []),
  ];
}

function CurrentCheck({ provider }: { provider: Provider }) {
  return (
    <Section
      title="Registration"
      description="What a person read on the official register, and when. Admissions OS does not read the register."
    >
      {provider.currentCheck ? (
        <DescriptionList items={checkItems(provider.currentCheck)} />
      ) : (
        <NoRecordsState
          title="No registration check yet"
          description="An owner or branch manager opens the official register, finds this provider and records what it says."
        />
      )}
    </Section>
  );
}

function CheckHistory({ providerId }: { providerId: string }) {
  const checks = useInfiniteQuery(registrationChecksQueryOptions(providerId));
  return (
    <Section title="All checks" card={false}>
      {checks.isPending ? (
        <ListSkeleton rows={2} label="Loading registration checks" />
      ) : checks.isError ? (
        <ErrorState error={checks.error} onRetry={() => void checks.refetch()} />
      ) : checks.data.pages[0]?.items.length === 0 ? (
        <NoRecordsState
          title="No checks recorded"
          description="Each registration check is kept here, newest first."
        />
      ) : (
        <>
          <RecordList label="Registration checks">
            {checks.data.pages
              .flatMap((page) => page.items)
              .map((check) => (
                <RecordRow key={check.id} className="flex-wrap justify-between gap-y-1">
                  <span className="grid gap-0.5">
                    <span className="tabular text-[13px] font-medium">
                      {`Read on ${formatIsoDate(check.checkedOn)}`}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {`Recorded ${formatDateTime(check.recordedAt)} by ${check.recordedBy?.name ?? 'a former colleague'}`}
                    </span>
                  </span>
                  <Badge tone={check.status === 'registered' ? 'success' : 'warning'}>
                    {REGISTRATION_STATUS_LABELS[check.status]}
                  </Badge>
                </RecordRow>
              ))}
          </RecordList>
          <ShowMore {...checks} failedText="Could not load more checks. Try again." />
        </>
      )}
    </Section>
  );
}
