import {
  can,
  type AiReadingStatus,
  type ExtractedField,
  type ExtractionSummary,
  type RevealedField,
  type Role,
} from '@aos/shared';
import { Badge, Button, EmptyState, FormMessage, Section, toast } from '@aos/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, ScanText, TriangleAlert } from 'lucide-react';
import { NoRecordsIllustration } from '@/illustrations';
import { requestDocumentReading, revealExtraction } from '@/lib/document-ai-actions';
import { documentAiKeys, fileAiQueryOptions } from '@/lib/document-ai-api';
import {
  CALENDAR_LABELS,
  describeEvidence,
  FIELD_STATUS_LABELS,
  QUALITY_NOTE_LABELS,
  READABILITY_LABELS,
} from '@/lib/document-ai-labels';
import { documentAiFailureMessage } from '@/lib/document-errors';
import { formatDate } from '@/lib/format';
import {
  aiOffDescription,
  AiMark,
  AiNoAccessState,
  AiOffState,
  AiRegionError,
  AiRegionSkeleton,
} from './ai-parts';

const SECTION_TITLE = 'What AI read';
const SECTION_DESCRIPTION =
  'Fields AI read from this file, with where on the page. Values stay hidden until you show them; each time is recorded.';

/** A value exactly as written on the document, with its calendar for a date. Never corrected. */
function RevealedValue({ value }: { value: RevealedField | undefined }) {
  if (!value?.valueAsWritten) return <span className="text-muted-foreground">Nothing read</span>;
  const date = value.date;
  return (
    <span className="grid gap-0.5">
      {/* Text, never HTML: a document's words are data (frontend.md, "Security"). */}
      <span className="font-medium break-words">{value.valueAsWritten}</span>
      {date ? (
        <span className="text-muted-foreground text-xs">
          {date.calendar === 'BS' && date.normalisedAd
            ? `${CALENDAR_LABELS[date.calendar]}; ${date.normalisedAd} AD`
            : CALENDAR_LABELS[date.calendar]}
        </span>
      ) : null}
    </span>
  );
}

/** One field: its label, the value or "Hidden", confidence, and where it was read. */
function FieldRow({
  field,
  revealed,
  isRevealed,
}: {
  field: ExtractedField;
  revealed: RevealedField | undefined;
  isRevealed: boolean;
}) {
  const evidence = describeEvidence(field);
  return (
    <li className="grid gap-1.5 px-4 py-3 text-[13px] sm:grid-cols-[11rem_1fr] sm:gap-4">
      <div className="text-muted-foreground">{field.labelEn}</div>
      <div className="grid min-w-0 gap-1.5">
        {field.status !== 'read' ? (
          <span>{FIELD_STATUS_LABELS[field.status]}</span>
        ) : isRevealed ? (
          <RevealedValue value={revealed} />
        ) : (
          <span className="text-muted-foreground">Hidden</span>
        )}
        <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          {field.confidence === 'low' ? <Badge tone="warning">Low confidence</Badge> : null}
          {field.confidence === 'high' ? <span>High confidence</span> : null}
          {field.needsPerson ? <Badge tone="warning">Needs a person to check</Badge> : null}
          {field.calendar && !isRevealed ? <span>{CALENDAR_LABELS[field.calendar]}</span> : null}
          {evidence ? <span className="tabular">{evidence}</span> : null}
        </div>
      </div>
    </li>
  );
}

/** What the reading says about the file itself: readable, quality, text addressed to software. */
function ReadingNotes({ extraction }: { extraction: ExtractionSummary }) {
  const notes = [
    extraction.readability === 'readable' ? null : READABILITY_LABELS[extraction.readability],
    extraction.instructionsFound
      ? 'This file contains text addressed to software. AI ignored it, and it is listed as a finding.'
      : null,
    extraction.needsPersonCount > 0
      ? extraction.needsPersonCount === 1
        ? 'One field needs a person to check it.'
        : `${String(extraction.needsPersonCount)} fields need a person to check them.`
      : null,
  ].filter((note): note is string => note !== null);
  if (notes.length === 0 && extraction.qualityNotes.length === 0) return null;
  return (
    <div className="bg-warning/10 grid gap-1.5 rounded-md px-3 py-2.5 text-[13px] leading-snug">
      {notes.map((note) => (
        <p key={note} className="flex items-start gap-2">
          <TriangleAlert aria-hidden="true" className="text-warning mt-px size-4 shrink-0" />
          <span>{note}</span>
        </p>
      ))}
      {extraction.qualityNotes.length > 0 ? (
        <p className="text-muted-foreground">
          {`About the image: ${extraction.qualityNotes.map((note) => QUALITY_NOTE_LABELS[note]).join(', ')}.`}
        </p>
      ) : null}
    </div>
  );
}

/** A reading, masked, with the audited reveal of its values. */
function Reading({
  studentId,
  extraction,
  canReveal,
}: {
  studentId: string;
  extraction: ExtractionSummary;
  canReveal: boolean;
}) {
  // The values live only in this mutation's answer: never in the query cache or storage.
  const reveal = useMutation({ mutationFn: () => revealExtraction(studentId, extraction.id) });
  const values = new Map(reveal.data?.values.map((value) => [value.key, value]));
  const isRevealed = reveal.isSuccess;
  const requestedBy = extraction.requestedBy?.name;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
          <AiMark />
          <span>
            {requestedBy
              ? `On ${formatDate(extraction.createdAt)}, asked for by ${requestedBy}`
              : `On ${formatDate(extraction.createdAt)}`}
          </span>
        </div>
        {canReveal && extraction.fields.some((field) => field.status === 'read') ? (
          isRevealed ? (
            <Button variant="secondary" size="sm" onClick={() => reveal.reset()}>
              <EyeOff aria-hidden="true" />
              Hide values
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              pending={reveal.isPending}
              onClick={() => reveal.mutate()}
            >
              <Eye aria-hidden="true" />
              {reveal.isPending ? 'Showing values' : 'Show values'}
            </Button>
          )
        ) : null}
      </div>
      {reveal.isError ? (
        <FormMessage>
          {documentAiFailureMessage(reveal.error, 'Could not show the values. Try again.')}
        </FormMessage>
      ) : null}
      <ReadingNotes extraction={extraction} />
      {extraction.fields.length === 0 ? (
        <EmptyState
          illustration={NoRecordsIllustration}
          className="py-8"
          title="No fields were read"
          description="AI found nothing it reads on this kind of document. Check the document yourself."
        />
      ) : (
        <ul
          aria-label="Fields read by AI"
          className="bg-card shadow-raised divide-border divide-y rounded-lg"
        >
          {extraction.fields.map((field) => (
            <FieldRow
              key={field.key}
              field={field}
              revealed={values.get(field.key)}
              isRevealed={isRevealed}
            />
          ))}
        </ul>
      )}
      <p className="text-muted-foreground text-[13px] leading-snug">
        If a value is wrong, the document is not changed. Record what you found on the finding, or
        return the document with a reason.
      </p>
    </div>
  );
}

/** Asks AI to read this document. Shown only when AI reading is on. */
function ReadButton({
  studentId,
  documentId,
  again,
}: {
  studentId: string;
  documentId: string;
  again: boolean;
}) {
  const queryClient = useQueryClient();
  const read = useMutation({
    mutationFn: () => requestDocumentReading(studentId, documentId),
    onSuccess: async () => {
      toast.success('Reading requested. It appears here when it is done.');
      await queryClient.invalidateQueries({ queryKey: documentAiKeys.file(studentId) });
    },
  });
  return (
    <div className="grid justify-items-center gap-2">
      <Button
        variant={again ? 'secondary' : 'default'}
        size="sm"
        pending={read.isPending}
        onClick={() => read.mutate()}
      >
        <ScanText aria-hidden="true" />
        {read.isPending ? 'Requesting' : again ? 'Read again with AI' : 'Read with AI'}
      </Button>
      {read.isError ? (
        <FormMessage>
          {documentAiFailureMessage(read.error, 'Could not ask for a reading. Try again.')}
        </FormMessage>
      ) : null}
    </div>
  );
}

function NotReadYet({
  studentId,
  documentId,
  status,
  canRun,
}: {
  studentId: string;
  documentId: string;
  status: AiReadingStatus;
  canRun: boolean;
}) {
  if (!status.available) return <AiOffState status={status} />;
  return (
    <EmptyState
      illustration={NoRecordsIllustration}
      className="py-8"
      title="Not read yet"
      description="AI can read the fields of this document, with where each was found, so they can be compared across the file. You decide what each finding means."
      {...(canRun
        ? { action: <ReadButton studentId={studentId} documentId={documentId} again={false} /> }
        : {})}
    />
  );
}

/**
 * The extraction view for one document (`docs/07-ai-system.md`, feature 1):
 * the fields AI read, their confidence, page and region, values masked until
 * an audited reveal. Nothing here edits the document.
 */
export default function DocumentReading({
  studentId,
  documentId,
  role,
}: {
  studentId: string;
  documentId: string;
  role: Role;
}) {
  const canRead = can(role, 'document_ai.read');
  const view = useQuery({ ...fileAiQueryOptions(studentId), enabled: canRead });

  function body() {
    if (!canRead) return <AiNoAccessState />;
    if (view.isPending) return <AiRegionSkeleton label="Loading what AI read" />;
    if (view.isError) {
      return (
        <AiRegionError
          title="Could not load what AI read"
          error={view.error}
          onRetry={() => void view.refetch()}
        />
      );
    }
    const { aiReading } = view.data;
    const document = view.data.documents.find((entry) => entry.documentId === documentId);
    if (document && !document.readable) {
      return (
        <EmptyState
          illustration={NoRecordsIllustration}
          className="py-8"
          title="AI does not read this kind of document"
          description="AI reads identity, birth, relationship and education documents. Check this one yourself."
        />
      );
    }
    if (!document?.extraction) {
      return (
        <NotReadYet
          studentId={studentId}
          documentId={documentId}
          status={aiReading}
          canRun={can(role, 'document_ai.run')}
        />
      );
    }
    return (
      <div className="grid gap-3">
        <Reading
          key={document.extraction.id}
          studentId={studentId}
          extraction={document.extraction}
          canReveal={can(role, 'document_ai.reveal')}
        />
        {aiReading.available ? (
          can(role, 'document_ai.run') ? (
            <div className="justify-self-start">
              <ReadButton studentId={studentId} documentId={documentId} again />
            </div>
          ) : null
        ) : (
          <p className="text-muted-foreground text-[13px]">{aiOffDescription(aiReading)}</p>
        )}
      </div>
    );
  }

  return (
    <Section title={SECTION_TITLE} description={SECTION_DESCRIPTION} card={false}>
      {body()}
    </Section>
  );
}
