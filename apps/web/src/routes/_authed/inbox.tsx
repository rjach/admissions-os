import { can } from '@aos/shared';
import { cn, Crumb, Page, PageHeader, SegmentedControl } from '@aos/ui';
import { createFileRoute, Outlet, useNavigate, useParams } from '@tanstack/react-router';
import * as z from 'zod/mini';
import { ConversationList } from '@/components/inbox/conversation-list';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import {
  conversationListQueryOptions,
  inboxFiltersOf,
  type ConversationFilters,
} from '@/lib/inbox-api';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { pickValidSearch } from '@/lib/search-params';

const crumbs = <Crumb current>Inbox</Crumb>;

/**
 * Written out, not imported: validateSearch stays in the first download.
 * The screen narrows each value with inboxFiltersOf.
 */
const INBOX_SEARCH = {
  view: z.string().check(z.regex(/^[a-z]{1,12}$/)),
  status: z.string().check(z.regex(/^[a-z]{1,12}$/)),
};

const VIEW_OPTIONS = [
  { value: 'mine', label: 'Mine' },
  { value: 'unassigned', label: 'Unassigned' },
  { value: 'all', label: 'All' },
] as const;

const STATUS_OPTIONS = [
  { value: 'open', label: 'Open' },
  { value: 'closed', label: 'Closed' },
] as const;

/**
 * `/inbox`: the shared WhatsApp inbox. The list of conversations sits beside
 * the open one on a wide screen; on a phone they are separate views.
 */
export const Route = createFileRoute('/_authed/inbox')({
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  validateSearch: (raw: Record<string, unknown>): { view?: string; status?: string } =>
    pickValidSearch(INBOX_SEARCH, raw),
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    if (!can(context.session.role, 'inbox.read')) return;
    // A failure is shown by the list region with its own retry, so the open conversation still works.
    await context.queryClient
      .infiniteQuery(conversationListQueryOptions(inboxFiltersOf(deps)))
      .catch(ignorePrefetchFailure);
  },
  pendingComponent: () => (
    <ListPageSkeleton crumbs={crumbs} label="Loading conversations" filters={2} width="wide" />
  ),
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} width="wide" />,
  component: InboxScreen,
});

function InboxScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'inbox.read')) return <PageNoAccess crumbs={crumbs} />;
  return <InboxBody />;
}

function InboxBody() {
  const filters = inboxFiltersOf(Route.useSearch());
  const navigate = useNavigate();
  const { conversationId } = useParams({ strict: false });
  const inThread = conversationId !== undefined;
  const setFilters = (next: Partial<ConversationFilters>) =>
    void navigate({ to: '.', search: { ...filters, ...next }, replace: true });

  return (
    <Page crumbs={crumbs} width="wide">
      <div className={cn(inThread && 'max-lg:hidden')}>
        <PageHeader
          title="Inbox"
          description="WhatsApp conversations on your office’s numbers. A message is sent only when a person presses Send."
        />
      </div>
      <div className="grid gap-6 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start">
        <div className={cn('grid min-w-0 gap-4', inThread && 'max-lg:hidden')}>
          <div className="grid gap-2">
            <SegmentedControl
              aria-label="Conversations to show"
              size="sm"
              value={filters.view}
              onChange={(view) => setFilters({ view })}
              options={VIEW_OPTIONS}
            />
            <SegmentedControl
              aria-label="Open or closed"
              size="sm"
              value={filters.status}
              onChange={(status) => setFilters({ status })}
              options={STATUS_OPTIONS}
            />
          </div>
          <div>
            <ConversationList filters={filters} />
          </div>
        </div>
        <div className={cn('min-w-0', !inThread && 'max-lg:hidden')}>
          <Outlet />
        </div>
      </div>
    </Page>
  );
}
