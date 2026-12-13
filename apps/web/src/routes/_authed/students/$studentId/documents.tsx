import { can, type Checklist, type ChecklistItemView, type Role } from '@aos/shared';
import { Button, buttonVariants, ListSkeleton, Section, Skeleton } from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { ListPlus, RefreshCw, SearchCheck, UserPen } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { addableDocuments, AddItemDialog } from '@/components/documents/add-item-dialog';
import { ChecklistItemRow, type ItemDialog } from '@/components/documents/checklist-item-row';
import { groupChecklist } from '@/components/documents/checklist-groups';
import { AiRegionSkeleton } from '@/components/documents/ai-parts';
import { ChecklistSummary } from '@/components/documents/checklist-summary';
import { NotApplicableDialog, ReopenDialog } from '@/components/documents/item-dialogs';
import { useFileRefresh } from '@/components/documents/use-file-refresh';
import { VersionsDialog } from '@/components/documents/versions-dialog';
import { RecordList } from '@/components/record-list';
import { ErrorState, NoAccessState, NoRecordsState } from '@/components/states';
import { fileAiQueryOptions } from '@/lib/document-ai-api';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { checklistQueryOptions } from '@/lib/documents-api';
import { studentQueryOptions } from '@/lib/students-api';
import { pageHead } from '@/lib/page-title';

// The file's findings load on first use, so the tab's chunk stays small and a failure in them
// never blocks uploads (ai-guardrails.md, "Failure behaviour").
const FindingsPanel = lazy(() => import('@/components/documents/findings-panel'));

// The facts form is the largest dialog here and is opened rarely, so it loads on first use.
const GenerateChecklistDialog = lazy(
  () => import('@/components/documents/generate-checklist-dialog'),
);

/** `/students/[id]/documents`: the checklist from the country packs, uploads, versions and status. */
export const Route = createFileRoute('/_authed/students/$studentId/documents')({
  head: () => pageHead('Documents', 'Student'),
  // The loader is its own chunk, fetched beside the screen's, so the documents schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'document.read')) return;
    // The findings start loading too, but never hold the tab: uploads work without them.
    if (can(context.session.role, 'document_ai.read')) {
      void context.queryClient
        .query(fileAiQueryOptions(params.studentId))
        .catch(ignorePrefetchFailure);
    }
    await context.queryClient.query(checklistQueryOptions(params.studentId));
  },
  pendingComponent: DocumentsSkeleton,
  errorComponent: ({ error, reset }) => <ErrorState error={error} onRetry={reset} />,
  component: DocumentsTab,
});

function DocumentsSkeleton() {
  return (
    <div>
      <div className="mb-6 flex flex-wrap gap-3" aria-hidden="true">
        <Skeleton className="h-5 w-40 rounded-full" />
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-4 w-56" />
      </div>
      <Skeleton className="mb-3 h-4 w-32" />
      <ListSkeleton rows={5} label="Loading the checklist" />
    </div>
  );
}

function DocumentsTab() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'document.read')) return <NoAccessState />;
  return <DocumentsBody role={role} />;
}

type OpenDialog =
  { kind: 'generate' } | { kind: 'add' } | { kind: ItemDialog; item: ChecklistItemView } | null;

function DocumentsBody({ role }: { role: Role }) {
  const { studentId } = Route.useParams();
  const { data } = useSuspenseQuery(checklistQueryOptions(studentId));
  const refresh = useFileRefresh(studentId);
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const close = () => setDialog(null);
  // Loaded by the student layout, so this reads the cache. The checklist comes from the
  // destination's pack: without one the API refuses, so say it before the facts are typed.
  const { data: student } = useSuspenseQuery(studentQueryOptions(studentId));
  const checklist = data.checklist;
  const canGenerate = can(role, 'checklist.generate');

  return (
    <>
      {checklist ? (
        <ChecklistBody
          studentId={studentId}
          checklist={checklist}
          role={role}
          onDialog={setDialog}
          onChanged={refresh}
        />
      ) : canGenerate && student.destinationCountry === null ? (
        <NoRecordsState
          title="Record the destination first"
          description="The checklist comes from the country pack for where the student plans to study. Record the destination on their profile, then build the checklist here."
          action={
            <Link
              to="/students/$studentId/profile"
              params={{ studentId }}
              className={buttonVariants({ size: 'sm' })}
            >
              <UserPen aria-hidden="true" />
              Open the profile
            </Link>
          }
        />
      ) : (
        <NoRecordsState
          title="No checklist yet"
          description="The checklist lists every document this student needs, from the country packs and the facts you record. Each document shows why it is asked for and where the requirement comes from."
          action={
            canGenerate ? (
              <Button size="sm" onClick={() => setDialog({ kind: 'generate' })}>
                <ListPlus aria-hidden="true" />
                Build the checklist
              </Button>
            ) : undefined
          }
        />
      )}
      <Dialogs
        studentId={studentId}
        checklist={checklist}
        role={role}
        dialog={dialog}
        onClose={close}
        onChanged={refresh}
      />
    </>
  );
}

function ChecklistBody({
  studentId,
  checklist,
  role,
  onDialog,
  onChanged,
}: {
  studentId: string;
  checklist: NonNullable<Checklist['checklist']>;
  role: Role;
  onDialog: (dialog: OpenDialog) => void;
  onChanged: () => Promise<unknown>;
}) {
  const canGenerate = can(role, 'checklist.generate');
  const canAdd = can(role, 'checklist.manage') && addableDocuments(checklist).length > 0;
  const groups = groupChecklist(checklist.items);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
        {can(role, 'review.read') ? (
          <Link
            to="/review/$fileId"
            params={{ fileId: studentId }}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            <SearchCheck aria-hidden="true" />
            Review the file
          </Link>
        ) : null}
        {canAdd ? (
          <Button variant="secondary" size="sm" onClick={() => onDialog({ kind: 'add' })}>
            <ListPlus aria-hidden="true" />
            Add a document
          </Button>
        ) : null}
        {canGenerate ? (
          <Button variant="secondary" size="sm" onClick={() => onDialog({ kind: 'generate' })}>
            <RefreshCw aria-hidden="true" />
            Rebuild checklist
          </Button>
        ) : null}
      </div>
      <ChecklistSummary
        checklist={checklist}
        {...(canGenerate ? { onRecordFacts: () => onDialog({ kind: 'generate' }) } : {})}
      />
      {groups.length === 0 ? (
        <NoRecordsState
          title="Nothing is required yet"
          description="With the facts recorded so far, the country packs ask for no documents. Record more facts to decide the rest."
        />
      ) : (
        <div className="grid gap-8">
          {groups.map((group) => (
            <Section
              key={group.id}
              title={group.title}
              description={group.description}
              card={false}
            >
              <RecordList label={group.title}>
                {group.items.map((item) => (
                  <ChecklistItemRow
                    key={item.id}
                    studentId={studentId}
                    item={item}
                    role={role}
                    onDialog={(kind, chosen) => onDialog({ kind, item: chosen })}
                    onChanged={onChanged}
                  />
                ))}
              </RecordList>
            </Section>
          ))}
        </div>
      )}
      <div className="mt-8">
        <Suspense fallback={<AiRegionSkeleton label="Loading the findings" />}>
          <FindingsPanel studentId={studentId} role={role} />
        </Suspense>
      </div>
    </>
  );
}

function Dialogs({
  studentId,
  checklist,
  role,
  dialog,
  onClose,
  onChanged,
}: {
  studentId: string;
  checklist: Checklist['checklist'];
  role: Role;
  dialog: OpenDialog;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  if (!dialog) return null;
  switch (dialog.kind) {
    case 'generate':
      return (
        <Suspense fallback={null}>
          <GenerateChecklistDialog
            studentId={studentId}
            hasRecordedFacts={(checklist?.recordedFacts.length ?? 0) > 0}
            isRebuild={checklist !== null}
            onClose={onClose}
            onChanged={onChanged}
          />
        </Suspense>
      );
    case 'add':
      return checklist ? (
        <AddItemDialog
          studentId={studentId}
          options={addableDocuments(checklist)}
          onClose={onClose}
          onChanged={onChanged}
        />
      ) : null;
    case 'versions':
      return (
        <VersionsDialog studentId={studentId} item={dialog.item} role={role} onClose={onClose} />
      );
    case 'not_applicable':
      return (
        <NotApplicableDialog
          studentId={studentId}
          item={dialog.item}
          onClose={onClose}
          onChanged={onChanged}
        />
      );
    case 'reopen':
      return (
        <ReopenDialog
          studentId={studentId}
          item={dialog.item}
          onClose={onClose}
          onChanged={onChanged}
        />
      );
  }
}
