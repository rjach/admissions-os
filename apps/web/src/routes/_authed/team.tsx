import { can, type Member, type Session } from '@aos/shared';
import { useSuspenseInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { ErrorState, NoAccessState, NoRecordsState } from '@/components/states';
import { ChangeRoleDialog } from '@/components/team/change-role-dialog';
import { DeactivateMemberDialog } from '@/components/team/deactivate-member-dialog';
import { InviteMemberDialog } from '@/components/team/invite-member-dialog';
import { Button } from '@/components/ui/button';
import { membersQueryOptions } from '@/lib/members-api';
import { ROLE_LABELS } from '@/lib/roles';

export const Route = createFileRoute('/_authed/team')({
  loader: async ({ context }) => {
    // Hiding is for display only; the API refuses the list for other roles anyway.
    if (!can(context.session.role, 'member.read')) return;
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

const SKELETON_ROWS = 3;

function TeamSkeleton() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-8" aria-busy="true" aria-label="Loading the team">
      <div className="bg-muted h-8 w-32 animate-pulse rounded-md" />
      <ul className="mt-6 grid gap-3">
        {Array.from({ length: SKELETON_ROWS }, (_, index) => (
          <li key={index} className="bg-muted h-20 animate-pulse rounded-lg" />
        ))}
      </ul>
    </div>
  );
}

function TeamError({ error }: { error: unknown }) {
  const router = useRouter();
  return <ErrorState error={error} onRetry={() => void router.invalidate()} />;
}

function TeamScreen() {
  const session = Route.useRouteContext({ select: (context) => context.session });
  if (!can(session.role, 'member.read')) return <NoAccessState />;
  return <TeamList session={session} />;
}

/** A member the owner may change: not the owner role, not themself, not already deactivated. */
function isManageable(member: Member, session: Session): boolean {
  return (
    member.role !== 'owner' &&
    member.status !== 'deactivated' &&
    member.email !== session.user.email
  );
}

function TeamList({ session }: { session: Session }) {
  const members = useSuspenseInfiniteQuery(membersQueryOptions);
  const canManage = can(session.role, 'member.manage');
  const rows = members.data.pages.flatMap((page) => page.items);

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Team</h1>
        {canManage ? <InviteMemberDialog /> : null}
      </div>
      {rows.length === 0 ? (
        <NoRecordsState
          title="No team members yet"
          description={
            canManage
              ? 'People you invite appear here, with their role and whether they have joined.'
              : 'People the owner invites appear here.'
          }
        />
      ) : (
        <ul className="mt-6 grid gap-3">
          {rows.map((member) => (
            <li
              key={member.id}
              className="bg-card flex flex-wrap items-center gap-3 rounded-lg border p-4"
            >
              {/* At least 12rem wide, so on a phone the buttons wrap below instead of squeezing the name. */}
              <div className="min-w-48 flex-1">
                <p className="truncate font-medium">{member.name}</p>
                <p className="text-muted-foreground truncate text-sm">{member.email}</p>
                <p className="mt-1 text-sm">
                  {ROLE_LABELS[member.role]}
                  <span className="text-muted-foreground"> · {STATUS_LABELS[member.status]}</span>
                </p>
              </div>
              {canManage && isManageable(member, session) ? (
                <div className="flex flex-wrap gap-2">
                  <ChangeRoleDialog member={member} />
                  <DeactivateMemberDialog member={member} />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {members.hasNextPage ? (
        <Button
          variant="outline"
          className="mt-4 w-full"
          onClick={() => void members.fetchNextPage()}
          disabled={members.isFetchingNextPage}
        >
          {members.isFetchingNextPage ? 'Loading more' : 'Show more'}
        </Button>
      ) : null}
      {members.isFetchNextPageError ? (
        <p role="alert" className="text-destructive mt-2 text-sm">
          Could not load more members. Try again.
        </p>
      ) : null}
    </div>
  );
}
