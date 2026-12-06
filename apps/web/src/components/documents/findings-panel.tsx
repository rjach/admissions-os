import { can, type ConsistencyRunResult, type FileAiView, type Role } from '@aos/shared';
import { Button, EmptyState, FormMessage, Section, SegmentedControl, toast } from '@aos/ui';
import { useMutation, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { GitCompareArrows } from 'lucide-react';
import { useState } from 'react';
import { RecordList, ShowMore } from '@/components/record-list';
import { AllDoneIllustration, ComingLaterIllustration } from '@/illustrations';
import { runConsistencyCheck } from '@/lib/document-ai-actions';
import { fileAiQueryOptions, findingsQueryOptions } from '@/lib/document-ai-api';
import { documentAiFailureMessage } from '@/lib/document-errors';
import {
  aiOffDescription,
  AiNoAccessState,
  AiRegionError,
  AiRegionSkeleton,
  FindingsDisclaimer,
} from './ai-parts';
import { FindingRow } from './finding-row';
import { useFileRefresh } from './use-file-refresh';

type Shown = 'open' | 'all';
const SHOWN_OPTIONS = [
  { value: 'open', label: 'Open' },
  { value: 'all', label: 'All' },
] as const;

function describeRun(result: ConsistencyRunResult): string {
  const compared =
    result.extractionsCompared === 1
      ? 'One reading compared'
      : `${String(result.extractionsCompared)} readings compared`;
  const opened =
    result.findingsOpened === 1
      ? 'one new finding'
      : `${String(result.findingsOpened)} new findings`;
  return `Check finished. ${compared}, ${opened}.`;
}

/**
 * Compares the latest reading of every current document in the file. Code
 * only: it calls no model, so it works while AI reading is off.
 */
function ConsistencyCheckButton({ studentId }: { studentId: string }) {
  const refresh = useFileRefresh(studentId);
  const run = useMutation({
    mutationFn: () => runConsistencyCheck(studentId),
    onSuccess: async (result) => {
      toast.success(describeRun(result));
      await refresh();
    },
  });
  return (
    <div className="grid justify-items-end gap-1">
      <Button variant="secondary" size="sm" pending={run.isPending} onClick={() => run.mutate()}>
        <GitCompareArrows aria-hidden="true" />
        {run.isPending ? 'Checking' : 'Run consistency check'}
      </Button>
      {run.isError ? (
        <FormMessage>
          {documentAiFailureMessage(run.error, 'Could not run the check. Try again.')}
        </FormMessage>
      ) : null}
    </div>
  );
}

/** Nothing to list: why, in words that never suggest the file is in order. */
function NoFindings({
  view,
  shown,
  scope,
}: {
  view: FileAiView;
  shown: Shown;
  scope: 'file' | 'document';
}) {
  const anyReading = view.documents.some((document) => document.extraction !== null);
  if (!anyReading) {
    const description = view.aiReading.available
      ? 'No document in this file has been read yet. Findings appear here once documents are read and compared.'
      : `Findings appear here once documents are read and compared. ${aiOffDescription(view.aiReading)}`;
    return (
      <EmptyState
        illustration={ComingLaterIllustration}
        className="py-8"
        title="Nothing compared yet"
        description={description}
      />
    );
  }
  return (
    <EmptyState
      illustration={AllDoneIllustration}
      className="py-8"
      title={shown === 'open' ? 'No open findings' : 'No findings'}
      description={
        scope === 'document'
          ? 'The checks found nothing to list for this document. A person still reviews it.'
          : 'The checks found nothing to list in this file. A person still reviews every document.'
      }
    />
  );
}

function FindingsList({
  studentId,
  role,
  view,
  documentId,
}: {
  studentId: string;
  role: Role;
  view: FileAiView;
  documentId: string | undefined;
}) {
  const [shown, setShown] = useState<Shown>('open');
  const refresh = useFileRefresh(studentId);
  const findings = useInfiniteQuery(
    findingsQueryOptions(studentId, {
      ...(documentId ? { documentId } : {}),
      ...(shown === 'open' ? { status: 'open' as const } : {}),
    }),
  );
  const items = findings.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <SegmentedControl
          value={shown}
          onChange={setShown}
          options={SHOWN_OPTIONS}
          size="sm"
          className="w-auto"
          aria-label="Which findings to show"
        />
        {can(role, 'document_ai.run') ? <ConsistencyCheckButton studentId={studentId} /> : null}
      </div>
      {findings.isPending ? (
        <AiRegionSkeleton label="Loading the findings" rows={2} />
      ) : findings.isError ? (
        <AiRegionError
          title="Could not load the findings"
          error={findings.error}
          onRetry={() => void findings.refetch()}
        />
      ) : items.length === 0 ? (
        <NoFindings view={view} shown={shown} scope={documentId ? 'document' : 'file'} />
      ) : (
        <div>
          <RecordList label="Findings">
            {items.map((finding) => (
              <FindingRow
                key={finding.id}
                studentId={studentId}
                finding={finding}
                documents={view.documents}
                canReveal={can(role, 'document_ai.reveal')}
                canDecide={can(role, 'finding.decide')}
                onDecided={refresh}
              />
            ))}
          </RecordList>
          <ShowMore
            hasNextPage={findings.hasNextPage}
            isFetchingNextPage={findings.isFetchingNextPage}
            isFetchNextPageError={findings.isFetchNextPageError}
            fetchNextPage={findings.fetchNextPage}
            failedText="Could not load more findings. Try again."
          />
        </div>
      )}
    </div>
  );
}

/**
 * Consistency findings for the whole file, or for one document: neutral
 * observations for a person to decide, with the disclaimer that they assist
 * review and do not check authenticity (`docs/07-ai-system.md`, feature 2).
 */
export default function FindingsPanel({
  studentId,
  role,
  documentId,
}: {
  studentId: string;
  role: Role;
  /** Only the findings that name this document. Absent: the whole file. */
  documentId?: string;
}) {
  const canRead = can(role, 'document_ai.read');
  const view = useQuery({ ...fileAiQueryOptions(studentId), enabled: canRead });

  function body() {
    if (!canRead) return <AiNoAccessState />;
    if (view.isPending) return <AiRegionSkeleton label="Loading the findings" />;
    if (view.isError) {
      return (
        <AiRegionError
          title="Could not load the findings"
          error={view.error}
          onRetry={() => void view.refetch()}
        />
      );
    }
    return (
      <FindingsList studentId={studentId} role={role} view={view.data} documentId={documentId} />
    );
  }

  return (
    <Section
      title="Findings"
      description={<FindingsDisclaimer {...(view.data ? { text: view.data.disclaimerEn } : {})} />}
      card={false}
    >
      {body()}
    </Section>
  );
}
