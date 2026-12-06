import { can, type Member, type Session } from '@aos/shared';
import {
  Avatar,
  Badge,
  Button,
  Crumb,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  FormMessage,
  ListSkeleton,
  Page,
  PageHeader,
} from '@aos/ui';
import { useSuspenseInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { ArrowRightLeft, MapPin, MoreHorizontal, UserCog, UserMinus, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { ErrorState, NoAccessState, NoRecordsState } from '@/components/states';
import { ChangeRoleDialog } from '@/components/team/change-role-dialog';
import { DeactivateMemberDialog } from '@/components/team/deactivate-member-dialog';
import { useBranchNames } from '@/components/pickers';
import { InviteMemberDialog } from '@/components/team/invite-member-dialog';
import { MemberBranchesDialog } from '@/components/team/member-branches-dialog';
import { ReassignWorkDialog } from '@/components/team/reassign-work-dialog';
import { membersQueryOptions } from '@/lib/members-api';
import { branchPickerQueryOptions } from '@/lib/organisation-api';
import { ROLE_LABELS } from '@/lib/roles';
import { ignorePrefetchFailure } from '@/lib/prefetch';

export const Route = createFileRoute('/_authed/settings/team')({
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    // Hiding is for display only; the API refuses the list for other roles anyway.
    if (!can(context.session.role, 'member.read')) return;
    // Branch names for each row. Not awaited: the list does not wait for them.
    void context.queryClient.query(branchPickerQueryOptions).catch(ignorePrefetchFailure);
    await context.queryClient.infiniteQuery(membersQueryOptions);
  },
  pendingComponent: TeamSkeleton,
  errorComponent: TeamError,
  component: TeamScreen,
});

const STATUS_LABELS: Record<Member['status'], string> = {
  invited: 'Invited',
  active: 'Active',
  deactivated: 'Deactivated',
};

const STATUS_TONES = { invited: 'warning', active: 'success', deactivated: 'neutral' } as const;

const crumbs = (
  <>
    <Crumb>Settings</Crumb>
    <Crumb current>Team</Crumb>
  </>
);

function TeamSkeleton() {
  return (
    <Page crumbs={crumbs}>
      <ListSkeleton rows={3} label="Loading the team" />
    </Page>
  );
}

function TeamError({ error }: { error: unknown }) {
  const router = useRouter();
  return (
    <Page crumbs={crumbs}>
      <ErrorState error={error} onRetry={() => void router.invalidate()} />
    </Page>
  );
}

function TeamScreen() {
  const session = Route.useRouteContext({ select: (context) => context.session });
  if (!can(session.role, 'member.read')) {
    return (
      <Page crumbs={crumbs}>
        <NoAccessState />
      </Page>
    );
  }
  return <TeamList session={session} />;
}

/** A member whose role, branches or access the owner may change: not an owner, not themself, still active. */
function isManageable(member: Member, session: Session): boolean {
  return (
    member.role !== 'owner' &&
    member.status !== 'deactivated' &&
    member.email !== session.user.email
  );
}

/** Work can be moved from anyone but oneself, including someone already deactivated. */
function canTakeWorkFrom(member: Member, session: Session): boolean {
  return member.email !== session.user.email && member.role !== 'owner';
}

type Task = 'role' | 'branches' | 'reassign' | 'deactivate';
type Managing = { member: Member; task: Task } | null;

function MemberMenu({
  member,
  manageable,
  onManage,
}: {
  member: Member;
  manageable: boolean;
  onManage: (task: Task) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="quiet" size="icon-sm" aria-label={`Manage ${member.name}`}>
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {manageable ? (
          <>
            <DropdownMenuItem onSelect={() => onManage('role')}>
              <UserCog aria-hidden="true" />
              Change role
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onManage('branches')}>
              <MapPin aria-hidden="true" />
              Change branches
            </DropdownMenuItem>
          </>
        ) : null}
        <DropdownMenuItem onSelect={() => onManage('reassign')}>
          <ArrowRightLeft aria-hidden="true" />
          Reassign work
        </DropdownMenuItem>
        {manageable ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem tone="destructive" onSelect={() => onManage('deactivate')}>
              <UserMinus aria-hidden="true" />
              Deactivate
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TeamList({ session }: { session: Session }) {
  const members = useSuspenseInfiniteQuery(membersQueryOptions);
  const branchName = useBranchNames();
  const canManage = can(session.role, 'member.manage');
  const rows = members.data.pages.flatMap((page) => page.items);
  const [inviting, setInviting] = useState(false);
  const [managing, setManaging] = useState<Managing>(null);
  const inviteButton = canManage ? (
    <Button onClick={() => setInviting(true)}>
      <UserPlus aria-hidden="true" />
      Invite a member
    </Button>
  ) : null;

  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Team"
        description={
          canManage
            ? 'Everyone with access to this organisation. Invite people, choose their role and branches, move their work, or end their access.'
            : 'Everyone with access to this organisation.'
        }
        actions={inviteButton}
      />
      {rows.length === 0 ? (
        <NoRecordsState
          title="No team members yet"
          description={
            canManage
              ? 'People you invite appear here, with their role and whether they have joined.'
              : 'People the owner invites appear here.'
          }
          action={inviteButton}
        />
      ) : (
        <ul className="bg-card shadow-raised divide-y rounded-lg">
          {rows.map((member) => {
            const isSelf = member.email === session.user.email;
            return (
              <li key={member.id} className="flex items-center gap-3 px-4 py-3">
                <Avatar name={member.name} size="lg" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 truncate text-sm font-medium">
                    <span className="truncate">{member.name}</span>
                    {isSelf ? (
                      <span className="text-faint-foreground text-xs font-normal">You</span>
                    ) : null}
                  </p>
                  <p className="text-muted-foreground truncate text-[13px]">{member.email}</p>
                  <p className="text-faint-foreground mt-0.5 truncate text-xs sm:hidden">
                    {ROLE_LABELS[member.role]} · {STATUS_LABELS[member.status]}
                  </p>
                  {member.role === 'owner' ? null : (
                    <p className="text-faint-foreground mt-0.5 truncate text-xs">
                      {member.branchIds.length > 0
                        ? member.branchIds.map(branchName).join(', ')
                        : 'No branch yet'}
                    </p>
                  )}
                </div>
                <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
                  <Badge tone="primary">{ROLE_LABELS[member.role]}</Badge>
                  <Badge tone={STATUS_TONES[member.status]} dot>
                    {STATUS_LABELS[member.status]}
                  </Badge>
                </div>
                {canManage && canTakeWorkFrom(member, session) ? (
                  <MemberMenu
                    member={member}
                    manageable={isManageable(member, session)}
                    onManage={(task) => setManaging({ member, task })}
                  />
                ) : (
                  <span aria-hidden="true" className="size-(--control-h-sm) shrink-0" />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {members.hasNextPage ? (
        <Button
          variant="secondary"
          size="sm"
          className="mt-4 w-full"
          onClick={() => void members.fetchNextPage()}
          pending={members.isFetchingNextPage}
        >
          {members.isFetchingNextPage ? 'Loading more' : 'Show more'}
        </Button>
      ) : null}
      {members.isFetchNextPageError ? (
        <div className="mt-2">
          <FormMessage>Could not load more members. Try again.</FormMessage>
        </div>
      ) : null}
      {canManage ? <InviteMemberDialog open={inviting} onOpenChange={setInviting} /> : null}
      {managing?.task === 'role' ? (
        <ChangeRoleDialog member={managing.member} onClose={() => setManaging(null)} />
      ) : null}
      {managing?.task === 'branches' ? (
        <MemberBranchesDialog member={managing.member} onClose={() => setManaging(null)} />
      ) : null}
      {managing?.task === 'reassign' ? (
        <ReassignWorkDialog member={managing.member} onClose={() => setManaging(null)} />
      ) : null}
      {managing?.task === 'deactivate' ? (
        <DeactivateMemberDialog member={managing.member} onClose={() => setManaging(null)} />
      ) : null}
    </Page>
  );
}
