import {
  Avatar,
  Badge,
  Button,
  cn,
  Combobox,
  Crumb,
  ListSkeleton,
  Page,
  PageHeader,
  type ComboboxOption,
} from '@aos/ui';
import type { AdminAuditEvent } from '@aos/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useState } from 'react';
import { LoadMore } from '@/components/load-more';
import { ErrorState, NoRecordsState } from '@/components/states';
import { auditQuery, type AuditFilters } from '@/lib/admin-api';
import { AUDIT_ACTION_LABELS, auditActionLabel, WARNING_ACTIONS } from '@/lib/audit-actions';
import { formatDay, formatTime } from '@/lib/format';
import { useStaffNames } from '@/lib/staff-names';

const ACTION_OPTIONS: ComboboxOption[] = Object.entries(AUDIT_ACTION_LABELS).map(
  ([code, words]) => ({ value: code, label: words, description: code, keywords: [code] }),
);

/** A code typed by hand: lower case, words joined by dots and underscores. */
// An action code is one long word. It breaks anywhere rather than push the row past a 360 px screen.
const ACTION_CODE_WRAP =
  'h-auto min-h-5 max-w-full shrink rounded-md py-0.5 whitespace-normal wrap-anywhere';

const normaliseActionCode = (text: string) => text.trim().toLowerCase().replace(/\s+/g, '_');

/** Events grouped under the day they happened, newest day first, as the API sends them. */
function byDay(events: readonly AdminAuditEvent[]): [string, AdminAuditEvent[]][] {
  const days = new Map<string, AdminAuditEvent[]>();
  for (const event of events) {
    const day = formatDay(event.occurredAt);
    days.set(day, [...(days.get(day) ?? []), event]);
  }
  return [...days.entries()];
}

/** Every action taken in the portal, newest first. Read-only: nothing here can change an entry. */
export function AuditScreen() {
  const [filters, setFilters] = useState<AuditFilters>({});
  const audit = useInfiniteQuery(auditQuery(filters));
  const staff = useStaffNames();
  const items = audit.data?.pages.flatMap((page) => page.items) ?? [];
  const filtered = Boolean(filters.staffId ?? filters.action);
  const staffOptions: ComboboxOption[] = staff.members.map((member) => ({
    value: member.id,
    label: member.name,
    description: member.email,
    icon: <Avatar name={member.name} size="sm" />,
  }));

  return (
    <Page crumbs={<Crumb current>Admin audit</Crumb>}>
      <PageHeader
        title="Admin audit"
        description="Every action in this portal, with who, when and why. Entries cannot be edited or removed."
      />
      <div role="search" className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center">
        <Combobox
          aria-label="Filter by admin"
          className="sm:max-w-64"
          value={filters.staffId ?? null}
          onChange={(staffId) =>
            setFilters((current) => ({ ...current, staffId: staffId ?? undefined }))
          }
          options={staffOptions}
          loading={staff.loading}
          placeholder="Any admin"
          searchPlaceholder="Search admins"
          emptyText="No admin has that name"
          clearable
        />
        <Combobox
          aria-label="Filter by action"
          className="sm:max-w-72"
          value={filters.action ?? null}
          onChange={(action) =>
            setFilters((current) => ({ ...current, action: action ?? undefined }))
          }
          options={ACTION_OPTIONS}
          selectedLabel={filters.action ? auditActionLabel(filters.action) : undefined}
          placeholder="Any action"
          searchPlaceholder="Search actions or type a code"
          emptyText="No action matches"
          allowCustom
          normaliseCustom={normaliseActionCode}
          clearable
        />
        {filtered ? (
          <Button variant="quiet" size="sm" onClick={() => setFilters({})}>
            <X aria-hidden="true" />
            Clear filters
          </Button>
        ) : null}
      </div>
      {audit.isPending ? (
        <ListSkeleton label="Loading the admin audit log" />
      ) : audit.isError ? (
        <ErrorState error={audit.error} onRetry={() => void audit.refetch()} />
      ) : items.length === 0 ? (
        <NoRecordsState
          title={filtered ? 'No actions match' : 'No actions yet'}
          description={
            filtered
              ? 'Try another admin or action, or clear the filters.'
              : 'Actions taken in this portal appear here.'
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6">
          {byDay(items).map(([day, events]) => (
            <section key={day} aria-label={day} className="grid grid-cols-1 gap-2">
              <h2 className="text-muted-foreground text-xs font-medium">{day}</h2>
              <ol className="bg-card shadow-raised divide-y rounded-lg">
                {events.map((event) => {
                  const who = staff.nameOf(event.staffId);
                  return (
                    <li key={event.id} className="flex gap-3 px-4 py-3">
                      <Avatar name={who} size="md" className="mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <p className="text-[13px] leading-snug">
                            <span className="font-medium">{who}</span>{' '}
                            <span className="text-muted-foreground">
                              {auditActionLabel(event.action).toLowerCase()}
                            </span>
                          </p>
                          {WARNING_ACTIONS.has(event.action) ? (
                            <Badge tone="warning" className={ACTION_CODE_WRAP}>
                              {event.action}
                            </Badge>
                          ) : (
                            <Badge
                              tone="outline"
                              className={cn('font-mono text-[11px]', ACTION_CODE_WRAP)}
                            >
                              {event.action}
                            </Badge>
                          )}
                        </div>
                        {event.reason ? (
                          <p className="text-foreground/90 mt-1 text-[13px] leading-relaxed">
                            “{event.reason}”
                          </p>
                        ) : null}
                        <p className="text-faint-foreground mt-1 truncate text-xs">
                          {event.targetType} <span className="font-mono">{event.targetId}</span>
                        </p>
                      </div>
                      <time
                        dateTime={event.occurredAt}
                        className="text-faint-foreground tabular shrink-0 text-xs"
                      >
                        {formatTime(event.occurredAt)}
                      </time>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
      <LoadMore
        hasMore={audit.hasNextPage}
        loading={audit.isFetchingNextPage}
        onLoad={() => void audit.fetchNextPage()}
      />
    </Page>
  );
}
