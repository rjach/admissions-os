import { can, type Role, type Template } from '@aos/shared';
import {
  Badge,
  Button,
  buttonVariants,
  Crumb,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ListSkeleton,
  Page,
  PageHeader,
  Section,
  Skeleton,
} from '@aos/ui';
import { useInfiniteQuery, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Archive, ArchiveRestore, FilePlus2, MoreHorizontal, PencilLine } from 'lucide-react';
import { useState } from 'react';
import { HeaderSkeleton, PageError, PageNoAccess } from '@/components/page-states';
import { RecordList, RecordRow, ShowMore } from '@/components/record-list';
import { ErrorState, RecordNotFoundState } from '@/components/states';
import {
  ArchiveTemplateDialog,
  NewVersionDialog,
  RenameTemplateDialog,
} from '@/components/templates/template-dialogs';
import { ApiError } from '@/lib/api-client';
import { PLACEHOLDER_LABELS, TEMPLATE_KIND_LABELS } from '@/lib/document-labels';
import { formatDateTime } from '@/lib/format';
import { LANGUAGE_LABELS } from '@/lib/labels';
import { templateQueryOptions, templateVersionsQueryOptions } from '@/lib/templates-api';
import { pageHead } from '@/lib/page-title';

const templatesCrumb = (
  <Crumb>
    <Link to="/templates">Templates</Link>
  </Crumb>
);
const loadingCrumbs = (
  <>
    {templatesCrumb}
    <Crumb current>Template</Crumb>
  </>
);

/** `/templates/[id]`: one template's current text, its placeholders and its versions. */
export const Route = createFileRoute('/_authed/templates/$templateId')({
  head: () => pageHead('Template'),
  // The loader is its own chunk, fetched beside the screen's, so this area's schemas stay
  // out of the first download (initial script budget, frontend.md).
  codeSplitGroupings: [['loader'], ['component'], ['errorComponent']],
  loader: async ({ context, params }) => {
    if (!can(context.session.role, 'template.read')) return;
    await context.queryClient.query(templateQueryOptions(params.templateId));
  },
  pendingComponent: () => (
    <Page crumbs={loadingCrumbs}>
      <HeaderSkeleton />
      <Skeleton className="h-80 rounded-lg" />
    </Page>
  ),
  errorComponent: TemplateError,
  component: TemplateScreen,
});

function TemplateError({ error }: { error: unknown }) {
  if (error instanceof ApiError && error.code === 'not_found') {
    return (
      <Page crumbs={loadingCrumbs}>
        <RecordNotFoundState
          title="This template is not available"
          description="It does not exist, or it belongs to another organisation."
          action={
            <Link to="/templates" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              Back to templates
            </Link>
          }
        />
      </Page>
    );
  }
  return <PageError crumbs={loadingCrumbs} error={error} />;
}

function TemplateScreen() {
  const role = Route.useRouteContext({ select: (context) => context.session.role });
  if (!can(role, 'template.read')) return <PageNoAccess crumbs={loadingCrumbs} />;
  return <TemplateBody role={role} />;
}

type TemplateDialog = 'version' | 'rename' | 'archive' | null;

function TemplateBody({ role }: { role: Role }) {
  const { templateId } = Route.useParams();
  const { data: template } = useSuspenseQuery(templateQueryOptions(templateId));
  const [dialog, setDialog] = useState<TemplateDialog>(null);
  const close = () => setDialog(null);
  const canManage = can(role, 'template.manage');
  const author = template.versionCreatedBy?.name ?? 'a former colleague';

  return (
    <Page
      crumbs={
        <>
          {templatesCrumb}
          <Crumb current>{template.name}</Crumb>
        </>
      }
    >
      <PageHeader
        title={template.name}
        meta={
          <>
            <Badge tone="primary">{TEMPLATE_KIND_LABELS[template.kind]}</Badge>
            {template.archived ? <Badge tone="neutral">Archived</Badge> : null}
            <span>{LANGUAGE_LABELS[template.language]}</span>
            <span className="tabular">{`Version ${String(template.currentVersion)}, ${formatDateTime(template.versionCreatedAt)} by ${author}`}</span>
          </>
        }
        actions={canManage ? <ManageActions template={template} onChoose={setDialog} /> : null}
      />
      {template.isDefault ? (
        <p className="bg-muted mb-6 rounded-md px-3 py-2.5 text-[13px] leading-snug">
          A starting template from Admissions OS, not an official format. Fill in the bracketed
          lines, and have your lawyer approve agreement text before you use it.
        </p>
      ) : null}
      <div className="grid gap-8 lg:grid-cols-[1fr_18rem]">
        <Section title="Text" description="As it reads before the placeholders are filled.">
          {/* Plain text, never markup: a template is shown exactly as written. */}
          <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-relaxed whitespace-pre-wrap">
            {template.body}
          </pre>
        </Section>
        <div className="grid content-start gap-8">
          <Section title="Placeholders used" card={false}>
            {template.placeholders.length === 0 ? (
              <p className="text-muted-foreground text-[13px]">
                None. The text is the same for everyone.
              </p>
            ) : (
              <ul className="grid gap-1.5 text-[13px]">
                {template.placeholders.map((placeholder) => (
                  <li key={placeholder} className="grid">
                    <span className="font-mono text-xs">{`{{${placeholder}}}`}</span>
                    <span className="text-muted-foreground">
                      {Object.entries(PLACEHOLDER_LABELS).find(
                        ([name]) => name === placeholder,
                      )?.[1] ?? ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <VersionHistory templateId={template.id} />
        </div>
      </div>
      {dialog === 'version' ? <NewVersionDialog template={template} onClose={close} /> : null}
      {dialog === 'rename' ? <RenameTemplateDialog template={template} onClose={close} /> : null}
      {dialog === 'archive' ? <ArchiveTemplateDialog template={template} onClose={close} /> : null}
    </Page>
  );
}

function ManageActions({
  template,
  onChoose,
}: {
  template: Template;
  onChoose: (dialog: TemplateDialog) => void;
}) {
  return (
    <>
      <Button onClick={() => onChoose('version')}>
        <FilePlus2 aria-hidden="true" />
        New version
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="quiet" size="icon" aria-label={`Manage ${template.name}`}>
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onChoose('rename')}>
            <PencilLine aria-hidden="true" />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onChoose('archive')}>
            {template.archived ? (
              <ArchiveRestore aria-hidden="true" />
            ) : (
              <Archive aria-hidden="true" />
            )}
            {template.archived ? 'Restore' : 'Archive'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

function VersionHistory({ templateId }: { templateId: string }) {
  const versions = useInfiniteQuery(templateVersionsQueryOptions(templateId));
  return (
    <Section title="Versions" card={false}>
      {versions.isPending ? (
        <ListSkeleton rows={2} label="Loading versions" />
      ) : versions.isError ? (
        <ErrorState error={versions.error} onRetry={() => void versions.refetch()} />
      ) : (
        <>
          <RecordList label="Versions">
            {versions.data.pages
              .flatMap((page) => page.items)
              .map((version) => (
                <RecordRow key={version.version} className="grid gap-0.5">
                  <span className="tabular text-[13px] font-medium">{`Version ${String(version.version)}`}</span>
                  <span className="text-muted-foreground text-xs">
                    {`${formatDateTime(version.createdAt)}, ${version.createdBy?.name ?? 'a former colleague'}`}
                  </span>
                </RecordRow>
              ))}
          </RecordList>
          <ShowMore {...versions} failedText="Could not load more versions. Try again." />
        </>
      )}
    </Section>
  );
}
