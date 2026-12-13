import {
  APPLICATION_PACK_SENSITIVE_FIELDS,
  can,
  type ApplicationPack,
  type Role,
} from '@aos/shared';
import {
  Badge,
  buttonVariants,
  Crumb,
  ListSkeleton,
  Page,
  PageHeader,
  Section,
  Skeleton,
} from '@aos/ui';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { ArrowRight, ExternalLink } from 'lucide-react';
import { ProviderGateList } from '@/components/applications/application-refusal';
import { CopyButton } from '@/components/copy-button';
import { OpenDocumentButton } from '@/components/documents/open-document';
import { HeaderSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { RecordList, RecordRow } from '@/components/record-list';
import { SensitiveValue } from '@/components/students/sensitive-field';
import { AllDoneState, NoRecordsState, RecordNotFoundState } from '@/components/states';
import { ApiError } from '@/lib/api-client';
import { PACK_FIELD_LABELS } from '@/lib/application-labels';
import { applicationPackQueryOptions } from '@/lib/applications-api';
import { ITEM_STATUS_LABELS } from '@/lib/document-labels';
import { formatIntake } from '@/lib/format';
import { pageHead } from '@/lib/page-title';

const applicationsCrumb = (
  <Crumb>
    <Link to="/applications">Applications</Link>
  </Crumb>
);

function crumbsFor(applicationId: string, current = 'Application pack') {
  return (
    <>
      {applicationsCrumb}
      <Crumb>
        <Link to="/applications/$applicationId" params={{ applicationId }}>
          Application
        </Link>
      </Crumb>
      <Crumb current>{current}</Crumb>
    </>
  );
}

const NOT_RECORDED = 'Not recorded';
const BYTES_PER_KB = 1024;
const BYTES_PER_MB = BYTES_PER_KB * BYTES_PER_KB;
const LINK_CLASS =
  'text-primary-ink inline-flex items-center gap-1 text-[13px] font-medium hover:underline';

type PackField = ApplicationPack['fields'][number];
type PackDocument = ApplicationPack['documents'][number];

/**
 * `/applications/[id]/pack`: every field and approved file the provider's
 * portal asks for, in order, to copy by hand. Nothing here signs in to the
 * portal, fills it or submits it.
 */
export const Route = createFileRoute('/_authed/applications/$applicationId_/pack')({
  head: () => pageHead('Application pack'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'application.pack_read')) return;
    await context.queryClient.query(applicationPackQueryOptions(params.applicationId));
  },
  pendingComponent: PackSkeleton,
  errorComponent: PackError,
  component: PackScreen,
});

function PackSkeleton() {
  const { applicationId } = Route.useParams();
  return (
    <Page crumbs={crumbsFor(applicationId)}>
      <HeaderSkeleton />
      <Skeleton className="mb-6 h-12 rounded-md" />
      <div className="grid gap-8 lg:grid-cols-2">
        <ListSkeleton rows={6} label="Loading the application pack" />
        <ListSkeleton rows={4} label="Loading the documents" />
      </div>
    </Page>
  );
}

function PackError({ error }: { error: unknown }) {
  const { applicationId } = Route.useParams();
  if (error instanceof ApiError && error.code === 'not_found') {
    return (
      <Page crumbs={crumbsFor(applicationId)}>
        <RecordNotFoundState
          title="This application is not available"
          description="It does not exist, or it is for a student you do not work with."
          action={
            <Link
              to="/applications"
              className={buttonVariants({ variant: 'secondary', size: 'sm' })}
            >
              Back to applications
            </Link>
          }
        />
      </Page>
    );
  }
  return <PageError crumbs={crumbsFor(applicationId)} error={error} />;
}

function PackScreen() {
  const { applicationId } = Route.useParams();
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'application.pack_read')) {
    return <PageNoAccess crumbs={crumbsFor(applicationId)} />;
  }
  return <PackBody role={role} />;
}

function PackBody({ role }: { role: Role }) {
  const { applicationId } = Route.useParams();
  const { data: pack } = useSuspenseQuery(applicationPackQueryOptions(applicationId));
  return (
    <Page crumbs={crumbsFor(applicationId)}>
      <PageHeader
        title="Application pack"
        description="Copy each field into the provider’s portal yourself, in your own browser. Nothing is sent, submitted or signed in to from here."
        meta={<span>{pack.provider.name}</span>}
        actions={
          pack.provider.portalUrl ? (
            <a
              href={pack.provider.portalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({ variant: 'secondary' })}
            >
              <ExternalLink aria-hidden="true" />
              Open the provider’s portal
            </a>
          ) : null
        }
      />
      <PackWarnings pack={pack} />
      <div className="grid gap-8 lg:grid-cols-2">
        <Section title="Fields" description="In the order most provider forms ask for them.">
          <RecordList label="Fields">
            {pack.fields.map((field) => (
              <FieldRow key={field.key} field={field} studentId={pack.studentId} role={role} />
            ))}
          </RecordList>
        </Section>
        <div className="grid content-start gap-8">
          <DocumentsSection pack={pack} role={role} />
          <OutstandingSection pack={pack} />
        </div>
      </div>
    </Page>
  );
}

function PackWarnings({ pack }: { pack: ApplicationPack }) {
  if (pack.providerGates.length === 0 && pack.fileApproved) return null;
  return (
    <div role="note" className="bg-muted mb-6 grid gap-4 rounded-md px-4 py-3">
      {pack.providerGates.length > 0 ? (
        <div className="grid gap-3">
          <p className="text-[13px] font-medium">
            The provider is not open for applications today. The application cannot be recorded as
            submitted until it is.
          </p>
          <ProviderGateList gates={pack.providerGates} providerId={pack.provider.id} />
        </div>
      ) : null}
      {pack.fileApproved ? null : (
        <div className="grid gap-1">
          <p className="text-[13px] font-medium">
            The student’s file approval does not count at the moment. The documents below are the
            ones approved before.
          </p>
          <Link
            to="/students/$studentId/documents"
            params={{ studentId: pack.studentId }}
            className={LINK_CLASS}
          >
            Open the documents
            <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </div>
      )}
    </div>
  );
}

/** What a person copies: the value as it should go into the form. */
function copyableValue(field: PackField): string | null {
  if (field.value === null) return null;
  return field.key === 'course.intake' ? formatIntake(field.value) : field.value;
}

function sensitiveFieldOf(key: PackField['key']) {
  return key === 'student.date_of_birth' || key === 'student.passport_number'
    ? APPLICATION_PACK_SENSITIVE_FIELDS[key]
    : null;
}

function FieldRow({ field, studentId, role }: { field: PackField; studentId: string; role: Role }) {
  const label = PACK_FIELD_LABELS[field.key];
  const sensitive = sensitiveFieldOf(field.key);
  const value = copyableValue(field);
  return (
    <RecordRow className="grid gap-1 sm:grid-cols-[11rem_1fr] sm:items-center">
      <span className="text-muted-foreground text-[13px]">{label}</span>
      {sensitive ? (
        <span className="text-[13px] font-medium">
          <SensitiveValue
            studentId={studentId}
            field={sensitive}
            label={label.toLowerCase()}
            isSet={field.isSet}
            canReveal={can(role, 'student.reveal_sensitive')}
            copyable
          />
        </span>
      ) : value === null ? (
        <span className="text-muted-foreground text-[13px]">{NOT_RECORDED}</span>
      ) : (
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 text-[13px] font-medium break-words select-all">{value}</span>
          <CopyButton
            value={value}
            label="Copy"
            size="sm"
            accessibleLabel={`Copy the ${label.toLowerCase()}`}
          />
        </span>
      )}
    </RecordRow>
  );
}

function sizeOf(document: PackDocument): string | null {
  const parts: string[] = [];
  if (document.format) parts.push(document.format.toUpperCase());
  if (document.pages !== null) {
    parts.push(document.pages === 1 ? '1 page' : `${String(document.pages)} pages`);
  }
  if (document.bytes !== null) {
    parts.push(
      document.bytes >= BYTES_PER_MB
        ? `${(document.bytes / BYTES_PER_MB).toFixed(1)} MB`
        : `${String(Math.max(1, Math.round(document.bytes / BYTES_PER_KB)))} KB`,
    );
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

function DocumentsSection({ pack, role }: { pack: ApplicationPack; role: Role }) {
  const canOpen = can(role, 'document.download');
  return (
    <Section
      title="Documents"
      description="Approved documents in checklist order. Save each one under the name shown, then upload it to the portal."
      card={false}
    >
      {pack.documents.length === 0 ? (
        <NoRecordsState
          title="No approved documents yet"
          description="Documents appear here once they are approved on the student’s checklist."
          action={
            <Link
              to="/students/$studentId/documents"
              params={{ studentId: pack.studentId }}
              className={buttonVariants({ variant: 'secondary', size: 'sm' })}
            >
              Open the documents
            </Link>
          }
        />
      ) : (
        <RecordList label="Documents">
          {pack.documents.map((document) => {
            const size = sizeOf(document);
            return (
              <RecordRow key={document.documentId} className="flex-wrap gap-y-2">
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <span className="text-[13px] font-medium">{document.nameEn}</span>
                  <span className="text-muted-foreground font-mono text-xs break-all">
                    {document.fileName}
                  </span>
                  {size ? (
                    <span className="text-faint-foreground tabular text-xs">{size}</span>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <CopyButton
                    value={document.fileName}
                    label="Copy name"
                    size="sm"
                    accessibleLabel={`Copy the file name for ${document.nameEn}`}
                  />
                  {canOpen ? (
                    <OpenDocumentButton
                      studentId={pack.studentId}
                      documentId={document.documentId}
                    />
                  ) : null}
                </div>
              </RecordRow>
            );
          })}
        </RecordList>
      )}
    </Section>
  );
}

function OutstandingSection({ pack }: { pack: ApplicationPack }) {
  return (
    <Section title="Still outstanding" card={false}>
      {pack.outstanding.length === 0 ? (
        <AllDoneState
          title="Nothing outstanding"
          description="Every document the checklist asks for is approved."
        />
      ) : (
        <RecordList label="Outstanding documents">
          {pack.outstanding.map((item) => (
            <RecordRow key={item.checklistItemId} className="justify-between">
              <span className="text-[13px]">{item.nameEn}</span>
              <Badge tone="warning">{statusLabel(item.status)}</Badge>
            </RecordRow>
          ))}
        </RecordList>
      )}
    </Section>
  );
}

/** The checklist status in words; a status this screen does not know is shown as outstanding. */
function statusLabel(status: string): string {
  return Object.entries(ITEM_STATUS_LABELS).find(([code]) => code === status)?.[1] ?? 'Outstanding';
}
