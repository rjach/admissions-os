import { can, ROLES } from '@aos/shared';
import {
  Avatar,
  Badge,
  Button,
  cn,
  Crumb,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  formatIsoDate,
  Page,
  PageHeader,
} from '@aos/ui';
import { useSuspenseInfiniteQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { MoreHorizontal, Paperclip, PencilLine, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  ComplianceFilesDialog,
  type FileSubject,
} from '@/components/compliance/compliance-files-dialog';
import {
  QualificationDialog,
  RemoveQualificationDialog,
  type Qualification,
} from '@/components/compliance/qualification-dialog';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { useBranchNames } from '@/components/pickers';
import { RecordList, ShowMore } from '@/components/record-list';
import { NoRecordsState } from '@/components/states';
import { staffRegisterQueryOptions } from '@/lib/compliance-api';
import { ROLE_LABELS } from '@/lib/roles';
import { pageHead } from '@/lib/page-title';

const crumbs = (
  <>
    <Crumb>
      <Link to="/compliance">Compliance</Link>
    </Crumb>
    <Crumb current>Staff register</Crumb>
  </>
);

/** `/compliance/staff`: each colleague's degree and counselling training, with certificates. */
export const Route = createFileRoute('/_authed/compliance/staff')({
  head: () => pageHead('Staff register', 'Compliance'),
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context }) => {
    if (!can(context.session.role, 'staff_register.read')) return;
    await context.queryClient.infiniteQuery(staffRegisterQueryOptions);
  },
  pendingComponent: () => <ListPageSkeleton crumbs={crumbs} label="Loading the staff register" />,
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: StaffScreen,
});

function StaffScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'staff_register.read')) return <PageNoAccess crumbs={crumbs} />;
  return <StaffBody canManage={can(role, 'staff_register.manage')} />;
}

interface Entry {
  member: { id: string; name: string };
  role: string;
  branchIds: string[];
  qualifications: (Qualification & { memberId: string })[];
  activeStudentCount: number;
}

type OpenDialog =
  | { kind: 'add'; member: Entry['member'] }
  | { kind: 'edit'; member: Entry['member']; qualification: Qualification }
  | { kind: 'remove'; member: Entry['member']; qualification: Qualification }
  | { kind: 'files'; subject: FileSubject };

/** A counsellor with students and no record is flagged. Nothing is blocked. */
function needsRecord(entry: Entry): boolean {
  return entry.activeStudentCount > 0 && entry.qualifications.length === 0;
}

function StaffBody({ canManage }: { canManage: boolean }) {
  const register = useSuspenseInfiniteQuery(staffRegisterQueryOptions);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const entries = register.data.pages.flatMap((page) => page.items);
  const close = () => setDialog(null);
  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Staff register"
        description="Each colleague’s degree and counselling training, with the certificate. Someone counselling students with no record on file is marked; their work is not blocked."
      />
      {entries.length === 0 ? (
        <NoRecordsState
          title="No colleagues yet"
          description="Colleagues you invite under Settings, Team appear here, ready for their degree and training records."
        />
      ) : (
        <>
          <RecordList label="Staff register">
            {entries.map((entry) => (
              <StaffRow
                key={entry.member.id}
                entry={entry}
                canManage={canManage}
                onDialog={setDialog}
              />
            ))}
          </RecordList>
          <ShowMore {...register} failedText="Could not load more colleagues. Try again." />
        </>
      )}
      {dialog ? <StaffDialog dialog={dialog} canManage={canManage} onClose={close} /> : null}
    </Page>
  );
}

function StaffDialog({
  dialog,
  canManage,
  onClose,
}: {
  dialog: OpenDialog;
  canManage: boolean;
  onClose: () => void;
}) {
  switch (dialog.kind) {
    case 'add':
      return <QualificationDialog member={dialog.member} qualification={null} onClose={onClose} />;
    case 'edit':
      return (
        <QualificationDialog
          member={dialog.member}
          qualification={dialog.qualification}
          onClose={onClose}
        />
      );
    case 'remove':
      return (
        <RemoveQualificationDialog
          member={dialog.member}
          qualification={dialog.qualification}
          onClose={onClose}
        />
      );
    case 'files':
      return (
        <ComplianceFilesDialog subject={dialog.subject} canUpload={canManage} onClose={onClose} />
      );
  }
}

function roleLabel(role: string): string {
  const known = ROLES.find((code) => code === role);
  return known ? ROLE_LABELS[known] : role;
}

function qualificationLine(qualification: Qualification): string {
  if (qualification.kind === 'degree') {
    return [qualification.institution, qualification.year ? String(qualification.year) : null]
      .filter(Boolean)
      .join(', ');
  }
  return [
    qualification.provider,
    qualification.completedOn ? `completed ${formatIsoDate(qualification.completedOn)}` : null,
  ]
    .filter(Boolean)
    .join(', ');
}

function StaffRow({
  entry,
  canManage,
  onDialog,
}: {
  entry: Entry;
  canManage: boolean;
  onDialog: (dialog: OpenDialog) => void;
}) {
  const branchName = useBranchNames();
  const flagged = needsRecord(entry);
  const { member } = entry;
  return (
    <li className={cn('grid gap-3 px-4 py-3', flagged && 'bg-warning/5')}>
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={member.name} />
        <div className="grid min-w-0 flex-1 basis-40 gap-0.5">
          <span className="truncate text-sm font-medium">{member.name}</span>
          <span className="text-muted-foreground truncate text-xs">
            {[roleLabel(entry.role), ...entry.branchIds.map(branchName)].join(', ')}
          </span>
        </div>
        <span className="text-muted-foreground tabular text-xs">
          {entry.activeStudentCount === 1
            ? '1 active student'
            : `${String(entry.activeStudentCount)} active students`}
        </span>
        {flagged ? <Badge tone="warning">No qualification record</Badge> : null}
        {canManage ? (
          <Button variant="secondary" size="sm" onClick={() => onDialog({ kind: 'add', member })}>
            <Plus aria-hidden="true" />
            Add record
          </Button>
        ) : null}
      </div>
      {entry.qualifications.length > 0 ? (
        <ul aria-label={`Records of ${member.name}`} className="grid gap-1 sm:pl-10">
          {entry.qualifications.map((qualification) => (
            <li key={qualification.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Badge tone="neutral">
                {qualification.kind === 'degree' ? 'Degree' : 'Training'}
              </Badge>
              <span className="min-w-0 flex-1 basis-40 text-[13px]">
                <span className="font-medium">{qualification.name}</span>
                <span className="text-muted-foreground">{` · ${qualificationLine(qualification)}`}</span>
              </span>
              <QualificationMenu
                member={member}
                qualification={qualification}
                canManage={canManage}
                onDialog={onDialog}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function QualificationMenu({
  member,
  qualification,
  canManage,
  onDialog,
}: {
  member: Entry['member'];
  qualification: Qualification;
  canManage: boolean;
  onDialog: (dialog: OpenDialog) => void;
}) {
  const files = () =>
    onDialog({
      kind: 'files',
      subject: {
        purpose: 'staff_qualification',
        subjectId: qualification.id,
        title: `Certificate for ${qualification.name}`,
      },
    });
  if (!canManage) {
    return (
      <Button variant="quiet" size="sm" onClick={files}>
        <Paperclip aria-hidden="true" />
        Certificate
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="quiet" size="icon-sm" aria-label={`Manage ${qualification.name}`}>
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={files}>
          <Paperclip aria-hidden="true" />
          Certificate
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onDialog({ kind: 'edit', member, qualification })}>
          <PencilLine aria-hidden="true" />
          Change
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          tone="destructive"
          onSelect={() => onDialog({ kind: 'remove', member, qualification })}
        >
          <Trash2 aria-hidden="true" />
          Remove
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
