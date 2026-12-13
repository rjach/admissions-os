import { can, type Branch } from '@aos/shared';
import {
  Badge,
  Button,
  Crumb,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Page,
  PageHeader,
} from '@aos/ui';
import { useSuspenseInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { DoorClosed, MapPin, MoreHorizontal, PencilLine, Plus } from 'lucide-react';
import { useState } from 'react';
import { BranchDialog } from '@/components/branches/branch-dialog';
import { CloseBranchDialog } from '@/components/branches/close-branch-dialog';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { NoRecordsState } from '@/components/states';
import { branchListQueryOptions } from '@/lib/organisation-api';
import { pageHead } from '@/lib/page-title';

const crumbs = (
  <>
    <Crumb>Settings</Crumb>
    <Crumb current>Branches</Crumb>
  </>
);

export const Route = createFileRoute('/_authed/settings/branches')({
  head: () => pageHead('Branches', 'Settings'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    if (!can(context.session.role, 'branch.read')) return;
    await context.queryClient.infiniteQuery(branchListQueryOptions);
  },
  pendingComponent: () => <ListPageSkeleton crumbs={crumbs} label="Loading branches" />,
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: BranchesScreen,
});

function BranchesScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'branch.read')) return <PageNoAccess crumbs={crumbs} />;
  return <BranchesBody canManage={can(role, 'branch.manage')} />;
}

type Managing = { task: 'add' } | { task: 'edit' | 'close'; branch: Branch } | null;

function BranchMenu({
  branch,
  onManage,
}: {
  branch: Branch;
  onManage: (task: 'edit' | 'close') => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="quiet" size="icon-sm" aria-label={`Manage ${branch.name}`}>
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => onManage('edit')}>
          <PencilLine aria-hidden="true" />
          Edit
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem tone="destructive" onSelect={() => onManage('close')}>
          <DoorClosed aria-hidden="true" />
          Close branch
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function BranchesBody({ canManage }: { canManage: boolean }) {
  const branches = useSuspenseInfiniteQuery(branchListQueryOptions);
  const rows = branches.data.pages.flatMap((page) => page.items);
  const [managing, setManaging] = useState<Managing>(null);
  const addButton = canManage ? (
    <Button onClick={() => setManaging({ task: 'add' })}>
      <Plus aria-hidden="true" />
      Add a branch
    </Button>
  ) : null;

  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Branches"
        description="Your offices. Staff work in one or more branches, and see the leads and students of those branches."
        actions={addButton}
      />
      {rows.length === 0 ? (
        <NoRecordsState
          title="No branches yet"
          description={
            canManage
              ? 'Add your first office. Enquiries and students are recorded against a branch.'
              : 'The owner adds the offices. Enquiries and students are recorded against a branch.'
          }
          action={addButton}
        />
      ) : (
        <RecordList label="Branches">
          {rows.map((branch) => (
            <RecordRow key={branch.id}>
              <MapPin aria-hidden="true" className="text-faint-foreground size-4 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{branch.name}</p>
                <p className="text-muted-foreground truncate text-[13px]">
                  {branch.address ?? 'No address recorded'}
                </p>
              </div>
              <Badge tone={branch.status === 'open' ? 'success' : 'neutral'} dot>
                {branch.status === 'open' ? 'Open' : 'Closed'}
              </Badge>
              {canManage && branch.status === 'open' ? (
                <BranchMenu branch={branch} onManage={(task) => setManaging({ task, branch })} />
              ) : canManage ? (
                <span aria-hidden="true" className="size-(--control-h-sm) shrink-0" />
              ) : null}
            </RecordRow>
          ))}
        </RecordList>
      )}
      <ShowMore {...branches} failedText="Could not load more branches. Try again." />
      {managing?.task === 'add' ? (
        <BranchDialog branch={null} onClose={() => setManaging(null)} />
      ) : null}
      {managing?.task === 'edit' ? (
        <BranchDialog branch={managing.branch} onClose={() => setManaging(null)} />
      ) : null}
      {managing?.task === 'close' ? (
        <CloseBranchDialog branch={managing.branch} onClose={() => setManaging(null)} />
      ) : null}
    </Page>
  );
}
