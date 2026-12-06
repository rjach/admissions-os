import { useInfiniteQuery } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { Field } from '@/components/field';
import { LoadMore } from '@/components/load-more';
import { PageHeader } from '@/components/page';
import { ErrorState, NoRecordsState } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ListSkeleton } from '@/components/ui/skeleton';
import { auditQuery, type AuditFilters } from '@/lib/admin-api';
import { formatDateTime } from '@/lib/format';

const OBJECT_ID = /^[0-9a-f]{24}$/;
const ACTION = /^[a-z_]+(\.[a-z_]+)*$/;

/** Every action taken in the portal, newest first. Read-only: nothing here can change an entry. */
export function AuditScreen() {
  const [staffId, setStaffId] = useState('');
  const [action, setAction] = useState('');
  const [filters, setFilters] = useState<AuditFilters>({});
  const [checked, setChecked] = useState(false);
  const audit = useInfiniteQuery(auditQuery(filters));
  const items = audit.data?.pages.flatMap((page) => page.items) ?? [];
  const staffError =
    checked && staffId && !OBJECT_ID.test(staffId) ? 'A 24-character staff ID' : undefined;
  const actionError =
    checked && action && !ACTION.test(action) ? 'An action such as plan.change' : undefined;

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setChecked(true);
    if ((staffId && !OBJECT_ID.test(staffId)) || (action && !ACTION.test(action))) return;
    setFilters({ staffId: staffId || undefined, action: action || undefined });
  }

  const filtered = Boolean(filters.staffId ?? filters.action);
  return (
    <>
      <PageHeader
        title="Admin audit"
        description="Every action in this portal, with who, when and why. It cannot be edited."
      />
      <form
        role="search"
        noValidate
        onSubmit={submit}
        className="mb-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      >
        <Field label="Staff ID" error={staffError}>
          <Input
            value={staffId}
            onChange={(event) => {
              setStaffId(event.target.value.trim());
            }}
          />
        </Field>
        <Field label="Action" error={actionError}>
          <Input
            value={action}
            placeholder="plan.change"
            onChange={(event) => {
              setAction(event.target.value.trim());
            }}
          />
        </Field>
        <Button type="submit" variant="outline">
          Filter
        </Button>
      </form>
      {audit.isPending ? (
        <ListSkeleton label="Loading the admin audit log" />
      ) : audit.isError ? (
        <ErrorState error={audit.error} onRetry={() => void audit.refetch()} />
      ) : items.length === 0 ? (
        <NoRecordsState
          title={filtered ? 'No actions match' : 'No actions yet'}
          description={
            filtered
              ? 'Try another staff ID or action.'
              : 'Actions taken in this portal appear here.'
          }
        />
      ) : (
        <ul className="divide-y rounded-lg border">
          {items.map((event) => (
            <li key={event.id} className="p-3 text-sm">
              <p className="font-medium">{event.action}</p>
              <p className="text-muted-foreground">
                {formatDateTime(event.occurredAt)} UTC · staff {event.staffId} · {event.targetType}{' '}
                {event.targetId}
              </p>
              {event.reason ? <p className="mt-1">{event.reason}</p> : null}
            </li>
          ))}
        </ul>
      )}
      <LoadMore
        hasMore={audit.hasNextPage}
        loading={audit.isFetchingNextPage}
        onLoad={() => void audit.fetchNextPage()}
      />
    </>
  );
}
