import { can, type AuditEvent, type AuditFilter } from '@aos/shared';
import { Button, Crumb, FormMessage, ListSkeleton, Page, PageHeader } from '@aos/ui';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { Download } from 'lucide-react';
import * as z from 'zod/mini';
import { AuditFilters, hasAuditFilter } from '@/components/compliance/audit-filters';
import { deliverCsv } from '@/components/compliance/csv-export';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState, NoResultsState } from '@/components/states';
import { exportAuditEvents } from '@/lib/compliance-actions';
import { auditEventsQueryOptions } from '@/lib/compliance-api';
import { complianceFailureMessage } from '@/lib/compliance-errors';
import { auditActionLabel, auditRecordTypeLabel, supportRouteOf } from '@/lib/compliance-labels';
import { formatDateTime } from '@/lib/format';
import { pickValidSearch } from '@/lib/search-params';
import { pageHead } from '@/lib/page-title';

const crumbs = (
  <>
    <Crumb>
      <Link to="/compliance">Compliance</Link>
    </Crumb>
    <Crumb current>Audit log</Crumb>
  </>
);

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Written out, not imported, so the audit schemas stay out of the first
 * download. Values are IDs, codes and dates, never personal data, so they may
 * sit in the address (`packages/shared/src/audit.ts`). The API checks them again.
 */
const AUDIT_SEARCH = {
  from: z.string().check(z.regex(DATE)),
  to: z.string().check(z.regex(DATE)),
  memberId: z.string().check(z.regex(/^[a-f0-9]{24}$/)),
  action: z.string().check(z.maxLength(80), z.regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_.]*$/)),
  resourceType: z.string().check(z.maxLength(80), z.regex(/^[a-z][a-z0-9_]*$/)),
};

/**
 * The filter to send. Checked again here because the router keeps the raw
 * value of a parameter that failed validateSearch. A range whose start is
 * after its end loses its end: the API would refuse it.
 */
function filterOf(search: Record<string, unknown>): AuditFilter {
  const valid: AuditFilter = pickValidSearch(AUDIT_SEARCH, search);
  if (!valid.from || !valid.to || valid.from <= valid.to) return valid;
  const withoutEnd: AuditFilter = {};
  for (const [key, value] of Object.entries(valid)) {
    if (key !== 'to') Object.assign(withoutEnd, { [key]: value });
  }
  return withoutEnd;
}

/** `/compliance/audit`: the organisation's audit log, filtered and exported. Owner only. */
export const Route = createFileRoute('/_authed/compliance/audit')({
  head: () => pageHead('Audit log', 'Compliance'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  validateSearch: (raw: Record<string, unknown>): AuditFilter => pickValidSearch(AUDIT_SEARCH, raw),
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    if (!can(context.session.role, 'audit.read')) return;
    await context.queryClient.infiniteQuery(auditEventsQueryOptions(filterOf(deps)));
  },
  pendingComponent: () => (
    <ListPageSkeleton crumbs={crumbs} label="Loading the audit log" filters={5} width="wide" />
  ),
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} width="wide" />,
  component: AuditScreen,
});

function AuditScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'audit.read')) return <PageNoAccess crumbs={crumbs} />;
  return <AuditBody canExport={can(role, 'audit.export')} />;
}

function AuditBody({ canExport }: { canExport: boolean }) {
  const filter = filterOf(Route.useSearch());
  const navigate = useNavigate({ from: Route.fullPath });
  const exporter = useMutation({
    mutationFn: () => exportAuditEvents(filter),
    onSuccess: (file) => deliverCsv(file, 'Audit log downloaded'),
  });
  const setFilter = (next: Partial<AuditFilter>) =>
    void navigate({
      search: (previous) => {
        const merged: Record<string, string | undefined> = { ...previous, ...next };
        return Object.fromEntries(
          Object.entries(merged).filter(([, value]) => value !== undefined),
        );
      },
      replace: true,
    });

  return (
    <Page crumbs={crumbs} width="wide">
      <PageHeader
        title="Audit log"
        description="Every change and every view of sensitive data in your organisation, newest first. People are shown by name and records by ID; no personal values are kept here."
        actions={
          canExport ? (
            <Button
              variant="secondary"
              pending={exporter.isPending}
              onClick={() => exporter.mutate()}
            >
              <Download aria-hidden="true" />
              {exporter.isPending ? 'Preparing the file' : 'Export CSV'}
            </Button>
          ) : null
        }
      />
      {exporter.isError ? (
        <div className="mb-4">
          <FormMessage>
            {complianceFailureMessage(exporter.error, 'Could not export the audit log. Try again.')}
          </FormMessage>
        </div>
      ) : null}
      <div className="mb-4">
        <AuditFilters filter={filter} onChange={setFilter} />
      </div>
      <AuditList filter={filter} onClear={() => void navigate({ search: {}, replace: true })} />
    </Page>
  );
}

function AuditList({ filter, onClear }: { filter: AuditFilter; onClear: () => void }) {
  const events = useInfiniteQuery(auditEventsQueryOptions(filter));
  if (events.isPending) return <ListSkeleton rows={8} label="Loading the audit log" />;
  if (events.isError) {
    return <ErrorState error={events.error} onRetry={() => void events.refetch()} />;
  }
  const items = events.data.pages.flatMap((page) => page.items);
  if (items.length === 0) {
    return hasAuditFilter(filter) ? (
      <NoResultsState
        title="Nothing matches these filters"
        description="Widen the dates or clear a filter."
        action={
          <Button variant="secondary" size="sm" onClick={onClear}>
            Clear filters
          </Button>
        }
      />
    ) : (
      <NoRecordsState
        title="Nothing recorded yet"
        description="Sign-ins, changes and views of sensitive data are recorded here as they happen."
      />
    );
  }
  return (
    <>
      <RecordList label="Audit events">
        {items.map((event) => (
          <AuditRow key={event.id} event={event} />
        ))}
      </RecordList>
      <ShowMore {...events} failedText="Could not load more of the audit log. Try again." />
    </>
  );
}

/** Who acted, in words: a colleague, Admissions OS support, or the system on someone's behalf. */
function actorText(event: AuditEvent): string {
  if (event.actorKind === 'platform_support') return 'Admissions OS support';
  if (event.actorKind === 'student') return 'Student portal';
  if (event.actorKind === 'system') {
    return event.onBehalfOf
      ? `Admissions OS (automatic), for ${event.onBehalfOf.name}`
      : 'Admissions OS (automatic)';
  }
  return event.actor?.name ?? 'A former colleague';
}

/**
 * What the event was about: the record type and its ID, or for a page support
 * opened or was refused, the route pattern and the record IDs in its path.
 */
function AuditRecord({ event }: { event: AuditEvent }) {
  const supportRoute = event.resourceType === 'route' ? supportRouteOf(event.resourceId) : null;
  if (!supportRoute) {
    return (
      <span className="text-muted-foreground truncate text-xs">
        <span>{`${auditRecordTypeLabel(event.resourceType)} `}</span>
        <span className="font-mono">{event.resourceId}</span>
      </span>
    );
  }
  return (
    <span className="text-muted-foreground grid gap-0.5 text-xs">
      <span className="truncate font-mono">{supportRoute.route}</span>
      {supportRoute.recordIds.length > 0 ? (
        <span className="font-mono break-all">{`Records: ${supportRoute.recordIds.join(', ')}`}</span>
      ) : null}
    </span>
  );
}

function AuditRow({ event }: { event: AuditEvent }) {
  return (
    <RecordRow className="flex-wrap items-start sm:flex-nowrap sm:items-center">
      <span className="text-muted-foreground tabular w-36 shrink-0 text-xs">
        {formatDateTime(event.occurredAt)}
      </span>
      <div className="grid min-w-0 flex-1 basis-48 gap-0.5">
        <span className="text-[13px] font-medium">{auditActionLabel(event.action)}</span>
        <AuditRecord event={event} />
      </div>
      <span className="text-[13px] sm:w-56 sm:text-right">{actorText(event)}</span>
    </RecordRow>
  );
}
