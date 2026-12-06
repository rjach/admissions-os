import {
  EXTRACTION_FIELDS,
  type FileAiView,
  type Finding,
  type FindingDecision,
  type RevealedFinding,
} from '@aos/shared';
import { Badge, Button, FormMessage, toast } from '@aos/ui';
import { useMutation } from '@tanstack/react-query';
import { Eye, EyeOff, ClipboardCheck, SearchCheck } from 'lucide-react';
import { useState } from 'react';
import { RecordRow } from '@/components/record-list';
import { decideFinding, revealFinding } from '@/lib/document-ai-actions';
import {
  CALENDAR_LABELS,
  describeEvidence,
  FINDING_SEVERITY_LABELS,
  FINDING_SOURCE_LABELS,
  FINDING_STATUS_LABELS,
  FINDING_STATUS_TONES,
} from '@/lib/document-ai-labels';
import { documentAiFailureMessage } from '@/lib/document-errors';
import { documentTypeName } from '@/lib/document-type-names';
import { formatDate } from '@/lib/format';
import { AiMark } from './ai-parts';
import { FindingDecisionDialog } from './finding-decision-dialog';

type FileDocuments = FileAiView['documents'];

/** The checks that exist because a value needs a person, not because two values differ. */
const NEEDS_PERSON_CHECKS: ReadonlySet<Finding['checkCode']> = new Set([
  'field_needs_person',
  'document_not_readable',
  'name_scripts_differ',
  'date_calendars_differ',
]);

function documentName(documents: FileDocuments, entry: Finding['documents'][number]): string {
  const current = documents.find((document) => document.documentId === entry.documentId);
  return current?.nameEn ?? documentTypeName(entry.documentType);
}

/** "Passport: Date of birth, Page 1, top right", for each document and field the finding names. */
function evidenceLines(finding: Finding, documents: FileDocuments): string[] {
  return finding.documents.flatMap((entry) => {
    const name = documentName(documents, entry);
    const reading = documents.find(
      (document) => document.documentId === entry.documentId,
    )?.extraction;
    const places = finding.fieldKeys.flatMap((key) => {
      const field = reading?.fields.find((candidate) => candidate.key === key);
      const place = field ? describeEvidence(field) : null;
      return place ? [`${EXTRACTION_FIELDS[key].labelEn}, ${place}`] : [];
    });
    return places.length > 0 ? places.map((place) => `${name}: ${place}`) : [name];
  });
}

/** The compared values, one line per document, exactly as written. */
function RevealedValues({
  revealed,
  finding,
  documents,
}: {
  revealed: RevealedFinding;
  finding: Finding;
  documents: FileDocuments;
}) {
  if (revealed.values.length === 0) {
    return <p className="text-muted-foreground text-[13px]">This finding holds no values.</p>;
  }
  return (
    <ul aria-label="Values compared" className="bg-muted grid gap-1.5 rounded-md px-3 py-2.5">
      {revealed.values.map((value) => {
        const entry = finding.documents.find((item) => item.documentId === value.documentId);
        const name = entry ? documentName(documents, entry) : 'Another document';
        return (
          <li key={`${value.documentId}-${value.key}`} className="grid gap-0.5 text-[13px]">
            <span className="text-muted-foreground text-xs">
              {`${name}, ${EXTRACTION_FIELDS[value.key].labelEn}`}
            </span>
            {/* Text, never HTML: a document's words are data. */}
            <span className="font-medium break-words">
              {value.valueAsWritten ?? 'Nothing read'}
            </span>
            {value.calendar ? (
              <span className="text-muted-foreground text-xs">
                {value.calendar === 'BS' && value.normalisedAd
                  ? `${CALENDAR_LABELS[value.calendar]}; ${value.normalisedAd} AD`
                  : CALENDAR_LABELS[value.calendar]}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function DecisionRecord({ finding }: { finding: Finding }) {
  if (finding.status === 'open' || finding.status === 'outdated') return null;
  const who = finding.decidedBy?.name ?? 'a former colleague';
  return (
    <p className="text-[13px] leading-snug">
      <span className="font-medium">
        {finding.decidedAt
          ? `${FINDING_STATUS_LABELS[finding.status]} by ${who} on ${formatDate(finding.decidedAt)}: `
          : `${FINDING_STATUS_LABELS[finding.status]} by ${who}: `}
      </span>
      {finding.resolutionNote}
    </p>
  );
}

/**
 * One finding: what differs and between which documents, in neutral words;
 * where on each page; how it was compared; the values hidden until an
 * audited reveal; and the decision a named person records.
 */
export function FindingRow({
  studentId,
  finding,
  documents,
  canReveal,
  canDecide,
  onDecided,
}: {
  studentId: string;
  finding: Finding;
  documents: FileDocuments;
  canReveal: boolean;
  canDecide: boolean;
  onDecided: () => Promise<unknown>;
}) {
  const [deciding, setDeciding] = useState(false);
  // The values live only in this mutation's answer: never in the query cache or storage.
  const reveal = useMutation({ mutationFn: () => revealFinding(studentId, finding.id) });
  const decide = useMutation({
    mutationFn: (decision: { outcome: FindingDecision; reason: string }) =>
      decideFinding(studentId, finding.id, decision),
    onSuccess: async () => {
      toast.success('Decision recorded');
      setDeciding(false);
      await onDecided();
    },
  });

  return (
    <RecordRow className="items-start">
      <SearchCheck aria-hidden="true" className="text-muted-foreground mt-0.5 size-4 shrink-0" />
      <div className="grid min-w-0 flex-1 gap-2">
        {/* Worded by code, without values (FindingSchema.observationEn). Text, never HTML. */}
        <p className="text-[13px] leading-snug font-medium">{finding.observationEn}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={FINDING_STATUS_TONES[finding.status]} dot>
            {FINDING_STATUS_LABELS[finding.status]}
          </Badge>
          <Badge tone={finding.severity === 'warning' ? 'warning' : 'neutral'}>
            {FINDING_SEVERITY_LABELS[finding.severity]}
          </Badge>
          {NEEDS_PERSON_CHECKS.has(finding.checkCode) ? (
            <Badge tone="warning">Needs a person to check</Badge>
          ) : null}
          {finding.aiProduced ? <AiMark>Values read by AI</AiMark> : null}
        </div>
        <ul className="text-muted-foreground grid gap-0.5 text-xs">
          {evidenceLines(finding, documents).map((line) => (
            <li key={line} className="tabular">
              {line}
            </li>
          ))}
          <li>{`${FINDING_SOURCE_LABELS[finding.source]}, ${formatDate(finding.createdAt)}`}</li>
        </ul>
        {reveal.data ? (
          <RevealedValues revealed={reveal.data} finding={finding} documents={documents} />
        ) : null}
        {reveal.isError ? (
          <FormMessage>
            {documentAiFailureMessage(reveal.error, 'Could not show the values. Try again.')}
          </FormMessage>
        ) : null}
        <DecisionRecord finding={finding} />
        <div className="flex flex-wrap gap-2">
          {canReveal ? (
            reveal.data ? (
              <Button variant="secondary" size="sm" onClick={() => reveal.reset()}>
                <EyeOff aria-hidden="true" />
                Hide the values
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                pending={reveal.isPending}
                onClick={() => reveal.mutate()}
              >
                <Eye aria-hidden="true" />
                {reveal.isPending ? 'Showing the values' : 'Show the values'}
              </Button>
            )
          ) : null}
          {canDecide && finding.status === 'open' ? (
            <Button size="sm" onClick={() => setDeciding(true)}>
              <ClipboardCheck aria-hidden="true" />
              Record a decision
            </Button>
          ) : null}
        </div>
      </div>
      <FindingDecisionDialog
        open={deciding}
        observation={finding.observationEn}
        pending={decide.isPending}
        failure={
          decide.isError
            ? documentAiFailureMessage(decide.error, 'Could not record the decision. Try again.')
            : null
        }
        onOpenChange={(open) => {
          if (!open) decide.reset();
          setDeciding(open);
        }}
        onConfirm={(decision) => decide.mutate(decision)}
      />
    </RecordRow>
  );
}
