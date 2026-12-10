import {
  Badge,
  Button,
  Crumb,
  ListSkeleton,
  Page,
  PageHeader,
  SegmentedControl,
  Select,
} from '@aos/ui';
import {
  ORGANISATION_DATA_REQUEST_DUE_DAYS,
  ORGANISATION_DATA_REQUEST_STATUSES,
  type OrganisationDataRequestKind,
  type OrganisationDataRequestStatus,
} from '@aos/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Clock, X } from 'lucide-react';
import { useState } from 'react';
import { LoadMore } from '@/components/load-more';
import { ErrorState, NoRecordsState } from '@/components/states';
import { formatDate } from '@/lib/format';
import { dataRequestsQuery, type DataRequestFilters } from '@/lib/support-api';

const KIND_LABELS: Record<OrganisationDataRequestKind, string> = {
  export: 'Full export',
  deletion: 'Deletion',
};

const STATUS_LABELS: Record<OrganisationDataRequestStatus, string> = {
  requested: 'Requested',
  in_progress: 'In progress',
  ready: 'Ready',
  completed: 'Completed',
  withdrawn: 'Withdrawn',
  failed: 'Failed',
};

const STATUS_TONES: Record<
  OrganisationDataRequestStatus,
  'neutral' | 'primary' | 'success' | 'warning' | 'danger'
> = {
  requested: 'warning',
  in_progress: 'primary',
  ready: 'success',
  completed: 'success',
  withdrawn: 'neutral',
  failed: 'danger',
};

type KindChoice = OrganisationDataRequestKind | 'any';
const ANY_STATUS = 'any';
type StatusChoice = OrganisationDataRequestStatus | typeof ANY_STATUS;

const KIND_OPTIONS: { value: KindChoice; label: string }[] = [
  { value: 'any', label: 'All' },
  { value: 'export', label: KIND_LABELS.export },
  { value: 'deletion', label: KIND_LABELS.deletion },
];

const STATUS_OPTIONS: { value: StatusChoice; label: string }[] = [
  { value: ANY_STATUS, label: 'Any status' },
  ...ORGANISATION_DATA_REQUEST_STATUSES.map((status) => ({
    value: status,
    label: STATUS_LABELS[status],
  })),
];

/**
 * Organisations' own export and deletion requests across tenants, with status
 * and due dates. Read only: never a student's request, the export file or who asked.
 */
export function DataRequestsScreen() {
  const [filters, setFilters] = useState<DataRequestFilters>({});
  const requests = useInfiniteQuery(dataRequestsQuery(filters));
  const items = requests.data?.pages.flatMap((page) => page.items) ?? [];
  const filtered = Boolean(filters.kind ?? filters.status);

  return (
    <Page crumbs={<Crumb current>Data requests</Crumb>}>
      <PageHeader
        title="Data requests"
        description={`Organisations’ requests for a full export or for deletion of their account, due ${String(ORGANISATION_DATA_REQUEST_DUE_DAYS)} days after they ask. The ${String(ORGANISATION_DATA_REQUEST_DUE_DAYS)} days are our own commitment, not a legal deadline. Deletion is carried out by the retention service, which is not built yet; nothing here deletes data.`}
      />
      <div role="search" className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center">
        <SegmentedControl
          aria-label="Filter by kind"
          className="sm:w-auto"
          value={filters.kind ?? 'any'}
          onChange={(kind) =>
            setFilters((current) => ({ ...current, kind: kind === 'any' ? undefined : kind }))
          }
          options={KIND_OPTIONS}
        />
        <Select
          aria-label="Filter by status"
          className="sm:max-w-48"
          value={filters.status ?? ANY_STATUS}
          onChange={(status) =>
            setFilters((current) => ({
              ...current,
              status: status === ANY_STATUS ? undefined : status,
            }))
          }
          options={STATUS_OPTIONS}
        />
        {filtered ? (
          <Button variant="quiet" size="sm" onClick={() => setFilters({})}>
            <X aria-hidden="true" />
            Clear filters
          </Button>
        ) : null}
      </div>
      {requests.isPending ? (
        <ListSkeleton label="Loading data requests" />
      ) : requests.isError ? (
        <ErrorState error={requests.error} onRetry={() => void requests.refetch()} />
      ) : items.length === 0 ? (
        <NoRecordsState
          title={filtered ? 'No requests match' : 'No data requests'}
          description={
            filtered
              ? 'Try another kind or status, or clear the filters.'
              : 'When an organisation’s owner asks for a full export or for deletion, it appears here.'
          }
        />
      ) : (
        <ul className="bg-card shadow-raised divide-y rounded-lg">
          {items.map((request) => (
            <li
              key={request.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3"
            >
              <div className="min-w-0 flex-1 basis-48">
                <Link
                  to="/tenants/$organisationId"
                  params={{ organisationId: request.organisationId }}
                  className="truncate text-sm font-medium hover:underline focus-visible:underline"
                >
                  {request.organisationName}
                </Link>
                <p className="text-muted-foreground tabular mt-0.5 text-[13px]">
                  {`${KIND_LABELS[request.kind]} · asked ${formatDate(request.requestedAt)} · due ${formatDate(request.dueAt)}`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {request.overdue ? (
                  <Badge tone="danger">
                    <Clock aria-hidden="true" className="size-3" />
                    Overdue
                  </Badge>
                ) : null}
                <Badge tone={STATUS_TONES[request.status]} dot>
                  {STATUS_LABELS[request.status]}
                </Badge>
              </div>
            </li>
          ))}
        </ul>
      )}
      <LoadMore
        hasMore={requests.hasNextPage}
        loading={requests.isFetchingNextPage}
        onLoad={() => void requests.fetchNextPage()}
      />
    </Page>
  );
}
