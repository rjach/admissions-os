import { can, ObjectIdSchema, type ChecklistItemView, type Role } from '@aos/shared';
import {
  Badge,
  buttonVariants,
  cn,
  Crumb,
  ListSkeleton,
  Page,
  PageHeader,
  Skeleton,
} from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect } from 'react';
import * as z from 'zod/mini';
import { groupChecklist } from '@/components/documents/checklist-groups';
import { FileApproval } from '@/components/documents/file-approval';
import { ItemReview } from '@/components/documents/item-review';
import { useFileRefresh } from '@/components/documents/use-file-refresh';
import { HeaderSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { NoRecordsState, RecordNotFoundState } from '@/components/states';
import { ApiError } from '@/lib/api-client';
import { fileAiQueryOptions } from '@/lib/document-ai-api';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { checklistQueryOptions } from '@/lib/documents-api';
import {
  FILE_REVIEW_STATE_LABELS,
  FILE_REVIEW_STATE_TONES,
  ITEM_STATUS_LABELS,
} from '@/lib/document-labels';
import { studentQueryOptions } from '@/lib/students-api';
import { pageHead } from '@/lib/page-title';

const reviewCrumb = (
  <Crumb>
    <Link to="/review">Review</Link>
  </Crumb>
);
const loadingCrumbs = (
  <>
    {reviewCrumb}
    <Crumb current>File</Crumb>
  </>
);

/** The item under review: an ID, so it may sit in the address. */
const FILE_SEARCH = z.object({ item: z.optional(ObjectIdSchema) });

/**
 * `/review/[fileId]`: one student's file, side by side. The checklist on one
 * side; the chosen document, its decision and its findings on the other; the
 * approval of the whole file at the top. The file is the student's, so the
 * file ID is the student ID.
 */
export const Route = createFileRoute('/_authed/review/$fileId')({
  head: () => pageHead('File review', 'Review'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  validateSearch: (raw: Record<string, unknown>) => {
    const parsed = FILE_SEARCH.safeParse(raw);
    return parsed.success ? parsed.data : {};
  },
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'review.read')) return;
    // What AI read starts loading too, but never holds the page: review works without it.
    if (can(context.session.role, 'document_ai.read')) {
      void context.queryClient
        .query(fileAiQueryOptions(params.fileId))
        .catch(ignorePrefetchFailure);
    }
    await Promise.all([
      context.queryClient.query(studentQueryOptions(params.fileId)),
      context.queryClient.query(checklistQueryOptions(params.fileId)),
    ]);
  },
  pendingComponent: ReviewSkeleton,
  errorComponent: ReviewError,
  component: ReviewFileScreen,
});

function ReviewSkeleton() {
  return (
    <Page crumbs={loadingCrumbs} width="wide">
      <HeaderSkeleton />
      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <ListSkeleton rows={6} label="Loading the file" />
        <div className="grid content-start gap-4" aria-hidden="true">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-64 rounded-lg" />
        </div>
      </div>
    </Page>
  );
}

function ReviewError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'not_found') {
    return (
      <Page crumbs={loadingCrumbs}>
        <RecordNotFoundState
          title="This file is not available"
          description="It does not exist, or it is not one of the files you review."
          action={
            <Link to="/review" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              Back to the review queue
            </Link>
          }
        />
      </Page>
    );
  }
  return <PageError crumbs={loadingCrumbs} error={error} />;
}

function ReviewFileScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'review.read')) return <PageNoAccess crumbs={loadingCrumbs} />;
  return <ReviewFileBody role={role} />;
}

/** The first document that waits for a reviewer, or else the first on the list. */
function defaultItem(items: readonly ChecklistItemView[]): ChecklistItemView | undefined {
  return (
    items.find((item) => item.status === 'uploaded' || item.status === 'in_review') ?? items[0]
  );
}

function ReviewFileBody({ role }: { role: Role }) {
  const { fileId } = Route.useParams();
  const { item: chosenId } = Route.useSearch();
  const { data: student } = useSuspenseQuery(studentQueryOptions(fileId));
  const { data } = useSuspenseQuery(checklistQueryOptions(fileId));
  const refresh = useFileRefresh(fileId);
  const checklist = data.checklist;
  const crumbs = (
    <>
      {reviewCrumb}
      <Crumb current>{student.fullName}</Crumb>
    </>
  );
  const items = checklist?.items ?? [];
  const chosen = items.find((item) => item.id === chosenId) ?? defaultItem(items);

  return (
    <Page crumbs={crumbs} width="wide">
      <PageHeader
        title={student.fullName}
        meta={
          checklist ? (
            <Badge tone={FILE_REVIEW_STATE_TONES[checklist.fileReviewState]} dot>
              {FILE_REVIEW_STATE_LABELS[checklist.fileReviewState]}
            </Badge>
          ) : null
        }
        actions={
          <FileApproval
            studentId={fileId}
            studentName={student.fullName}
            checklist={checklist}
            role={role}
            onChanged={refresh}
          />
        }
      />
      {!checklist || items.length === 0 ? (
        <NoRecordsState
          title="Nothing to review yet"
          description="This student has no checklist, or nothing on it yet. Build it from the student’s Documents tab."
          action={
            <Link
              to="/students/$studentId/documents"
              params={{ studentId: fileId }}
              className={buttonVariants({ variant: 'secondary', size: 'sm' })}
            >
              Open the documents
            </Link>
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
          <ItemNavigator items={items} chosenId={chosen?.id} />
          {chosen ? (
            <ItemReview
              key={chosen.id}
              studentId={fileId}
              item={chosen}
              role={role}
              onChanged={refresh}
            />
          ) : null}
        </div>
      )}
    </Page>
  );
}

/**
 * The file's documents, grouped as on the Documents tab. Each is a link, so
 * the chosen document is in the address and the back button works. On a
 * phone the list sits above the document; choosing moves focus to it.
 */
function ItemNavigator({
  items,
  chosenId,
}: {
  items: ChecklistItemView[];
  chosenId: string | undefined;
}) {
  // After a choice, take keyboard and screen reader focus to the document.
  useEffect(() => {
    if (!chosenId) return;
    const heading = document.getElementById('review-item-heading');
    if (heading && document.activeElement?.closest('[data-review-nav]')) heading.focus();
  }, [chosenId]);

  return (
    <nav aria-label="Documents in this file" data-review-nav className="grid content-start gap-5">
      {groupChecklist(items).map((group) => (
        <div key={group.id} className="grid gap-1.5">
          <h2 className="text-muted-foreground px-2 text-xs font-medium">{group.title}</h2>
          <ul className="grid gap-0.5">
            {group.items.map((item) => (
              <li key={item.id}>
                <Link
                  from={Route.fullPath}
                  search={{ item: item.id }}
                  aria-current={item.id === chosenId ? 'page' : undefined}
                  className={cn(
                    'hover:bg-accent flex min-h-9 items-center justify-between gap-2 rounded-md px-2 py-1.5 text-[13px] pointer-coarse:min-h-11',
                    'aria-[current=page]:bg-primary-soft aria-[current=page]:text-primary-ink',
                  )}
                >
                  <span className="min-w-0 truncate">{item.nameEn}</span>
                  <span className="text-muted-foreground shrink-0 text-xs">
                    {ITEM_STATUS_LABELS[item.status]}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
