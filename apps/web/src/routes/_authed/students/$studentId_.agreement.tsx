import { can, type Agreement, type AgreementListItem, type Role } from '@aos/shared';
import {
  Badge,
  Button,
  buttonVariants,
  cn,
  Crumb,
  ListSkeleton,
  Page,
  PageHeader,
  Section,
  Skeleton,
} from '@aos/ui';
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Check, FileSignature, RefreshCw, Send } from 'lucide-react';
import { useState } from 'react';
import { GenerateAgreementDialog } from '@/components/agreements/generate-agreement-dialog';
import { RecordSentDialog } from '@/components/agreements/record-sent-dialog';
import { OpenDocumentButton } from '@/components/documents/open-document';
import { UploadControl } from '@/components/documents/upload-control';
import { HeaderSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, NoRecordsState, RecordNotFoundState } from '@/components/states';
import { requestAgreementUploadTicket } from '@/lib/agreements-actions';
import { studentUploadChecker } from '@/lib/documents-actions';
import {
  agreementKeys,
  agreementListQueryOptions,
  agreementQueryOptions,
} from '@/lib/agreements-api';
import { ApiError } from '@/lib/api-client';
import {
  AGREEMENT_STATUS_LABELS,
  AGREEMENT_STATUS_TONES,
  SEND_CHANNEL_LABELS,
  SIGNATURE_METHOD_LABELS,
} from '@/lib/document-labels';
import { formatDate, formatDateTime } from '@/lib/format';
import { homeKeys } from '@/lib/home-api';
import { studentKeys, studentQueryOptions } from '@/lib/students-api';
import { pageHead } from '@/lib/page-title';

const studentsCrumb = (
  <Crumb>
    <Link to="/students">Students</Link>
  </Crumb>
);
const loadingCrumbs = (
  <>
    {studentsCrumb}
    <Crumb current>Service agreement</Crumb>
  </>
);

/**
 * `/students/[id]/agreement`: the service agreement. Generate it from a
 * template, record how the student received it, upload the signed copy.
 * A signed agreement is what lets a student move from onboarding to documents.
 */
export const Route = createFileRoute('/_authed/students/$studentId_/agreement')({
  head: () => pageHead('Service agreement', 'Student'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'agreement.read')) return;
    await Promise.all([
      context.queryClient.query(studentQueryOptions(params.studentId)),
      context.queryClient.infiniteQuery(agreementListQueryOptions(params.studentId)),
    ]);
  },
  pendingComponent: () => (
    <Page crumbs={loadingCrumbs}>
      <HeaderSkeleton />
      <Skeleton className="mb-6 h-16 rounded-lg" />
      <Skeleton className="h-72 rounded-lg" />
    </Page>
  ),
  errorComponent: AgreementError,
  component: AgreementScreen,
});

function AgreementError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'not_found') {
    return (
      <Page crumbs={loadingCrumbs}>
        <RecordNotFoundState
          title="This student is not available"
          description="They do not exist, or they are not one of the students you work with."
          action={
            <Link to="/students" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              Back to students
            </Link>
          }
        />
      </Page>
    );
  }
  return <PageError crumbs={loadingCrumbs} error={error} />;
}

function AgreementScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'agreement.read')) return <PageNoAccess crumbs={loadingCrumbs} />;
  return <AgreementBody role={role} />;
}

/** Refreshes the agreements and what a signature changes: the student's possible moves and their timeline. */
function useAgreementRefresh(studentId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [
        agreementKeys.student(studentId),
        studentKeys.detail(studentId),
        studentKeys.timeline(studentId),
        homeKeys.today(),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}

type AgreementDialog = 'generate' | 'sent' | null;

function AgreementBody({ role }: { role: Role }) {
  const { studentId } = Route.useParams();
  const { data: student } = useSuspenseQuery(studentQueryOptions(studentId));
  const agreements = useInfiniteQuery(agreementListQueryOptions(studentId));
  const refresh = useAgreementRefresh(studentId);
  const [dialog, setDialog] = useState<AgreementDialog>(null);
  const close = () => setDialog(null);
  const all = agreements.data?.pages.flatMap((page) => page.items) ?? [];
  const current = all.find((agreement) => agreement.status !== 'void');
  const earlier = all.filter((agreement) => agreement !== current);
  const canManage = can(role, 'agreement.manage');
  const crumbs = (
    <>
      {studentsCrumb}
      <Crumb>
        <Link to="/students/$studentId" params={{ studentId }}>
          {student.fullName}
        </Link>
      </Crumb>
      <Crumb current>Service agreement</Crumb>
    </>
  );

  return (
    <Page crumbs={crumbs}>
      <PageHeader
        title="Service agreement"
        description={`The agreement between your consultancy and ${student.fullName}. A signed agreement is needed before the student moves to documents.`}
        actions={
          canManage && current?.status !== 'signed' && current ? (
            <Button variant="secondary" onClick={() => setDialog('generate')}>
              <RefreshCw aria-hidden="true" />
              Generate a new one
            </Button>
          ) : null
        }
      />
      {agreements.isPending ? (
        <ListSkeleton rows={3} label="Loading the agreement" />
      ) : agreements.isError ? (
        <ErrorState error={agreements.error} onRetry={() => void agreements.refetch()} />
      ) : current ? (
        <CurrentAgreement
          studentId={studentId}
          summary={current}
          role={role}
          onRecordSent={() => setDialog('sent')}
          onChanged={refresh}
        />
      ) : (
        <NoRecordsState
          title="No service agreement yet"
          description="Generate it from your agreement template with the student’s details, give it to the student, then upload the signed copy."
          action={
            canManage ? (
              <Button size="sm" onClick={() => setDialog('generate')}>
                <FileSignature aria-hidden="true" />
                Generate the agreement
              </Button>
            ) : undefined
          }
        />
      )}
      {earlier.length > 0 ? (
        <Section
          title="Earlier agreements"
          description="Replaced by a later one. Kept as they were."
          card={false}
          className="mt-8"
        >
          <RecordList label="Earlier agreements">
            {earlier.map((agreement) => (
              <RecordRow key={agreement.id}>
                <span className="flex-1 text-[13px]">
                  {`Template version ${String(agreement.templateVersion)}, generated ${formatDate(agreement.generatedAt)}`}
                </span>
                <Badge tone={AGREEMENT_STATUS_TONES[agreement.status]}>
                  {AGREEMENT_STATUS_LABELS[agreement.status]}
                </Badge>
              </RecordRow>
            ))}
          </RecordList>
          <ShowMore {...agreements} failedText="Could not load more agreements. Try again." />
        </Section>
      ) : null}
      {dialog === 'generate' ? (
        <GenerateAgreementDialog
          studentId={studentId}
          replacing={current !== undefined && current.status !== 'signed'}
          onClose={close}
          onChanged={refresh}
        />
      ) : null}
      {dialog === 'sent' && current ? (
        <RecordSentDialog
          studentId={studentId}
          agreementId={current.id}
          onClose={close}
          onChanged={refresh}
        />
      ) : null}
    </Page>
  );
}

/** The three steps of an agreement, each said in words with its date. */
function AgreementSteps({ agreement }: { agreement: AgreementListItem }) {
  const steps = [
    {
      label: 'Generated',
      done: true,
      detail: `${formatDate(agreement.generatedAt)}${agreement.generatedBy ? ` by ${agreement.generatedBy.name}` : ''}`,
    },
    {
      label: 'Given to the student',
      done: agreement.sentAt !== null || agreement.status === 'signed',
      detail: agreement.sentAt
        ? `${formatDate(agreement.sentAt)}${agreement.sentChannel ? `, ${SEND_CHANNEL_LABELS[agreement.sentChannel].toLowerCase()}` : ''}`
        : 'Not recorded',
    },
    {
      label: 'Signed',
      done: agreement.status === 'signed',
      detail: agreement.signedAt
        ? `${formatDate(agreement.signedAt)}${agreement.signatureMethod ? `, ${SIGNATURE_METHOD_LABELS[agreement.signatureMethod].toLowerCase()}` : ''}`
        : 'Not yet',
    },
  ];
  return (
    <ol
      aria-label="Agreement steps"
      className="bg-card shadow-raised grid gap-3 rounded-lg p-4 sm:grid-cols-3"
    >
      {steps.map((step) => (
        <li key={step.label} className="flex items-start gap-2.5">
          <span
            aria-hidden="true"
            className={cn(
              'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border',
              step.done ? 'bg-success/10 text-success border-transparent' : 'text-faint-foreground',
            )}
          >
            {step.done ? <Check className="size-3" /> : null}
          </span>
          <span className="grid gap-0.5">
            <span className="text-[13px] font-medium">
              {step.label}
              <span className="sr-only">{step.done ? ': done' : ': not done'}</span>
            </span>
            <span className="text-muted-foreground text-xs">{step.detail}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function CurrentAgreement({
  studentId,
  summary,
  role,
  onRecordSent,
  onChanged,
}: {
  studentId: string;
  summary: AgreementListItem;
  role: Role;
  onRecordSent: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const detail = useQuery(agreementQueryOptions(studentId, summary.id));
  const canManage = can(role, 'agreement.manage');
  const open = summary.status === 'draft' || summary.status === 'sent';
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={AGREEMENT_STATUS_TONES[summary.status]} dot>
          {AGREEMENT_STATUS_LABELS[summary.status]}
        </Badge>
        <span className="text-muted-foreground tabular text-[13px]">
          {`From template version ${String(summary.templateVersion)}`}
        </span>
      </div>
      <AgreementSteps agreement={summary} />
      {canManage && open ? (
        <div className="flex flex-wrap items-start gap-2">
          <Button variant="secondary" size="sm" onClick={onRecordSent}>
            <Send aria-hidden="true" />
            {summary.sentAt ? 'Record another handover' : 'Record that the student has it'}
          </Button>
          <UploadControl
            checker={studentUploadChecker(studentId)}
            name="The signed agreement"
            label="Upload the signed copy"
            requestTicket={() => requestAgreementUploadTicket(studentId, summary.id)}
            onUploaded={onChanged}
          />
        </div>
      ) : null}
      {detail.isPending ? (
        <Skeleton className="h-72 rounded-lg" />
      ) : detail.isError ? (
        <ErrorState error={detail.error} onRetry={() => void detail.refetch()} />
      ) : (
        <AgreementDetail studentId={studentId} agreement={detail.data} role={role} />
      )}
    </div>
  );
}

function AgreementDetail({
  studentId,
  agreement,
  role,
}: {
  studentId: string;
  agreement: Agreement;
  role: Role;
}) {
  const signed = agreement.signedDocument;
  return (
    <>
      {signed ? (
        <Section title="Signed copy" card={false}>
          <div className="bg-card shadow-raised flex flex-wrap items-center justify-between gap-3 rounded-lg p-4">
            <p className="text-muted-foreground tabular text-[13px]">
              {`Uploaded ${formatDateTime(signed.uploadedAt)}${signed.uploadedBy.member ? ` by ${signed.uploadedBy.member.name}` : ''}`}
            </p>
            {can(role, 'document.download') && signed.status === 'current' ? (
              <OpenDocumentButton
                studentId={studentId}
                documentId={signed.id}
                label="Open the signed copy"
              />
            ) : null}
          </div>
        </Section>
      ) : null}
      <Section
        title="Agreement text"
        description="As generated. Check it before you give it to the student."
      >
        {/* Plain text, never markup. */}
        <pre className="overflow-x-auto p-4 font-sans text-[13px] leading-relaxed whitespace-pre-wrap">
          {agreement.renderedText}
        </pre>
      </Section>
    </>
  );
}
