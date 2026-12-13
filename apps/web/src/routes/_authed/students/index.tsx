import {
  can,
  DESTINATION_COUNTRIES,
  IntakeSchema,
  ObjectIdSchema,
  SearchTextSchema,
  STUDENT_STAGES,
  type Role,
  type StudentListItem,
} from '@aos/shared';
import { Button, buttonVariants, Crumb, ListSkeleton, Page, PageHeader } from '@aos/ui';
import {
  useInfiniteQuery,
  type InfiniteData,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useCallback, useState, type ReactNode } from 'react';
import * as z from 'zod/mini';
import { ListPageSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import {
  BranchFilter,
  CodeFilter,
  IntakePicker,
  MemberPicker,
  useBranchNames,
} from '@/components/pickers';
import { FilterBar, RecordList, ShowMore } from '@/components/record-list';
import { SearchBox } from '@/components/search-box';
import { ErrorState, NoRecordsState, NoResultsState } from '@/components/states';
import { StudentRow } from '@/components/students/student-row';
import { DESTINATION_LABELS, optionsOf, STUDENT_STAGE_LABELS } from '@/lib/labels';
import { directoryQueryOptions } from '@/lib/members-api';
import { branchPickerQueryOptions } from '@/lib/organisation-api';
import { pickValidSearch } from '@/lib/search-params';
import {
  studentListQueryOptions,
  studentSearchQueryOptions,
  type StudentFilters,
} from '@/lib/students-api';
import { ignorePrefetchFailure } from '@/lib/prefetch';
import { pageHead } from '@/lib/page-title';

const crumbs = <Crumb current>Students</Crumb>;

/** Filters only, never search text: text is personal data and stays out of the address. */
const STUDENT_SEARCH = {
  stage: z.enum(STUDENT_STAGES),
  intake: IntakeSchema,
  counsellorMemberId: ObjectIdSchema,
  branchId: ObjectIdSchema,
  destinationCountry: z.enum(DESTINATION_COUNTRIES),
};

const COUNSELLOR_ROLES: readonly Role[] = ['owner', 'branch_manager', 'counsellor'];

export const Route = createFileRoute('/_authed/students/')({
  head: () => pageHead('Students'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  validateSearch: (raw: Record<string, unknown>): StudentFilters =>
    pickValidSearch(STUDENT_SEARCH, raw),
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    if (!can(context.session.role, 'student.read')) return;
    void context.queryClient.query(branchPickerQueryOptions).catch(ignorePrefetchFailure);
    void context.queryClient.query(directoryQueryOptions).catch(ignorePrefetchFailure);
    await context.queryClient.infiniteQuery(studentListQueryOptions(deps));
  },
  pendingComponent: () => <ListPageSkeleton crumbs={crumbs} label="Loading students" filters={5} />,
  errorComponent: ({ error }) => <PageError crumbs={crumbs} error={error} />,
  component: StudentsScreen,
});

function StudentsScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'student.read')) return <PageNoAccess crumbs={crumbs} />;
  return <StudentsBody role={role} />;
}

function hasAnyFilter(filters: StudentFilters): boolean {
  // Only valid, set filters survive validateSearch, so any key means a filter is on.
  return Object.keys(filters).length > 0;
}

function StudentsBody({ role }: { role: Role }) {
  const filters = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const [text, setText] = useState('');
  const onSettle = useCallback((settled: string) => setText(settled), []);
  const setFilter = (next: Partial<StudentFilters>) =>
    void navigate({ search: (previous) => ({ ...previous, ...next }), replace: true });
  const clearFilters = () => void navigate({ search: {}, replace: true });
  const addStudent = can(role, 'student.create') ? (
    <Link to="/students/new" className={buttonVariants()}>
      <Plus aria-hidden="true" />
      New student
    </Link>
  ) : null;

  return (
    <Page crumbs={crumbs} width="wide">
      <PageHeader
        title="Students"
        description="Everyone you work with, from onboarding to after arrival. Search by name, phone or email."
        actions={addStudent}
      />
      <div className="mb-2">
        <SearchBox
          label="Search students"
          placeholder="Search by name, phone or email"
          onSettle={onSettle}
        />
      </div>
      <FilterBar>
        <CodeFilter
          label="Stage"
          allLabel="All stages"
          value={filters.stage}
          onChange={(stage) => setFilter({ stage })}
          options={optionsOf(STUDENT_STAGES, STUDENT_STAGE_LABELS)}
        />
        <IntakePicker
          aria-label="Intake"
          value={filters.intake ?? null}
          onChange={(intake) => setFilter({ intake: intake ?? undefined })}
          placeholder="Any intake"
        />
        {role === 'counsellor' ? null : (
          <MemberPicker
            aria-label="Counsellor"
            value={filters.counsellorMemberId ?? null}
            onChange={(counsellorMemberId) =>
              setFilter({ counsellorMemberId: counsellorMemberId ?? undefined })
            }
            roles={COUNSELLOR_ROLES}
            placeholder="Any counsellor"
            clearable
          />
        )}
        <BranchFilter value={filters.branchId} onChange={(branchId) => setFilter({ branchId })} />
        <CodeFilter
          label="Destination"
          allLabel="All destinations"
          value={filters.destinationCountry}
          onChange={(destinationCountry) => setFilter({ destinationCountry })}
          options={optionsOf(DESTINATION_COUNTRIES, DESTINATION_LABELS)}
        />
        {hasAnyFilter(filters) ? (
          <Button variant="quiet" size="sm" onClick={clearFilters} className="justify-self-start">
            Clear filters
          </Button>
        ) : null}
      </FilterBar>
      {SearchTextSchema.safeParse(text).success ? (
        <SearchResults filters={filters} text={text} />
      ) : (
        <StudentList filters={filters} onClear={clearFilters} addStudent={addStudent} />
      )}
    </Page>
  );
}

type StudentPages = UseInfiniteQueryResult<
  InfiniteData<{ items: StudentListItem[]; nextCursor: string | null }>
>;

function StudentRows({ query }: { query: StudentPages }) {
  const branchName = useBranchNames();
  if (!query.data) return null;
  return (
    <>
      <RecordList label="Students">
        {query.data.pages
          .flatMap((page) => page.items)
          .map((student) => (
            <StudentRow
              key={student.id}
              student={student}
              branchName={branchName(student.branchId)}
            />
          ))}
      </RecordList>
      <ShowMore {...query} failedText="Could not load more students. Try again." />
    </>
  );
}

function StudentList({
  filters,
  onClear,
  addStudent,
}: {
  filters: StudentFilters;
  onClear: () => void;
  addStudent: ReactNode;
}) {
  const students = useInfiniteQuery(studentListQueryOptions(filters));
  if (students.isPending) return <ListSkeleton rows={6} label="Loading students" />;
  if (students.isError) {
    return <ErrorState error={students.error} onRetry={() => void students.refetch()} />;
  }
  if (students.data.pages[0]?.items.length === 0) {
    return hasAnyFilter(filters) ? (
      <NoResultsState
        title="No students match these filters"
        description="Try another stage, intake, counsellor, branch or destination."
        action={
          <Button variant="secondary" size="sm" onClick={onClear}>
            Clear filters
          </Button>
        }
      />
    ) : (
      <NoRecordsState
        title="No students yet"
        description="Students appear here when an enquiry is converted or someone adds one."
        action={addStudent}
      />
    );
  }
  return <StudentRows query={students} />;
}

function SearchResults({ filters, text }: { filters: StudentFilters; text: string }) {
  const results = useInfiniteQuery(studentSearchQueryOptions(filters, text));
  if (results.isPending) return <ListSkeleton rows={4} label="Searching" />;
  if (results.isError) {
    return <ErrorState error={results.error} onRetry={() => void results.refetch()} />;
  }
  if (results.data.pages[0]?.items.length === 0) {
    return (
      <NoResultsState
        title="No students match this search"
        description="Check the spelling, or search by phone number or email instead. Filters above still apply."
      />
    );
  }
  return <StudentRows query={results} />;
}
