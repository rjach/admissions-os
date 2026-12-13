import {
  PREFERRED_LANGUAGES,
  ShortTextSchema,
  TEMPLATE_KINDS,
  type Template,
  type TemplateKind,
} from '@aos/shared';
import {
  Button,
  ConfirmDialog,
  DialogBody,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FormMessage,
  Input,
  SegmentedControl,
  Select,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { TEMPLATE_KIND_LABELS } from '@/lib/document-labels';
import { LANGUAGE_LABELS, optionsOf } from '@/lib/labels';
import {
  addTemplateVersion,
  createTemplate,
  installDefaultTemplates,
  updateTemplate,
} from '@/lib/templates-actions';
import { templateKeys } from '@/lib/templates-api';
import { templateFailureMessage, templateTextError, TemplateTextField } from './template-text';

type Language = (typeof PREFERRED_LANGUAGES)[number];

function useTemplateRefresh() {
  const queryClient = useQueryClient();
  return (templateId?: string) =>
    Promise.all(
      [
        templateKeys.lists(),
        ...(templateId ? [templateKeys.detail(templateId), templateKeys.versions(templateId)] : []),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}

/** Saves edited text as the next version. Agreements already generated keep the version they used. */
export function NewVersionDialog({
  template,
  onClose,
}: {
  template: Template;
  onClose: () => void;
}) {
  const refresh = useTemplateRefresh();
  const [body, setBody] = useState(template.body);
  const [error, setError] = useLiveErrors<string | undefined>(undefined, errorNow, [body]);
  const save = useMutation({
    mutationFn: () => addTemplateVersion(template.id, body),
    onSuccess: async (result) => {
      toast.success(`Version ${String(result.version)} saved`);
      await refresh(template.id);
      onClose();
    },
  });

  /** The check on what is on screen now. */
  function errorNow(): string | undefined {
    return (
      templateTextError(template.kind, body) ??
      (body.trim() === template.body.trim()
        ? 'The text is the same as the current version.'
        : undefined)
    );
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = errorNow();
    setError(problem);
    if (!problem) save.mutate();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>{`New version of ${template.name}`}</DialogTitle>
            <DialogDescription>
              {`This becomes version ${String(template.currentVersion + 1)}. Earlier versions are kept, and agreements already generated keep the text they were made from.`}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="block">
            <TemplateTextField kind={template.kind} value={body} onChange={setBody} error={error} />
          </DialogBody>
          {save.isError ? (
            <FormMessage>
              {templateFailureMessage(save.error, 'Could not save the version. Try again.')}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={save.isPending}>
              {save.isPending ? 'Saving' : 'Save new version'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface NewTemplateErrors {
  name?: string;
  body?: string;
}

/** Starts a template from blank text. */
export function NewTemplateDialog({ onClose }: { onClose: () => void }) {
  const refresh = useTemplateRefresh();
  const navigate = useNavigate();
  const [kind, setKind] = useState<TemplateKind>('agreement');
  const [name, setName] = useState('');
  const [language, setLanguage] = useState<Language>('en');
  const [body, setBody] = useState('');
  const [errors, setErrors] = useLiveErrors<NewTemplateErrors>({}, errorsNow, [kind, name, body]);
  const create = useMutation({
    mutationFn: () => createTemplate({ kind, name: name.trim(), language, body }),
    onSuccess: async (result) => {
      toast.success('Template created');
      await refresh();
      onClose();
      await navigate({ to: '/templates/$templateId', params: { templateId: result.templateId } });
    },
  });

  /** The form's checks on what is on screen now. */
  function errorsNow(): NewTemplateErrors {
    const next: NewTemplateErrors = {};
    if (!ShortTextSchema.safeParse(name).success) next.name = 'Give the template a short name.';
    const bodyError = templateTextError(kind, body);
    if (bodyError) next.body = bodyError;
    return next;
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorsNow();
    setErrors(next);
    if (Object.keys(next).length === 0) create.mutate();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !create.isPending && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>New template</DialogTitle>
            <DialogDescription>
              Text your consultancy uses again and again. Have your lawyer approve agreement text
              before use.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Kind">
                <Select
                  value={kind}
                  onChange={setKind}
                  options={optionsOf(TEMPLATE_KINDS, TEMPLATE_KIND_LABELS)}
                />
              </Field>
              <Field label="Language">
                <SegmentedControl<Language>
                  aria-label="Language"
                  value={language}
                  onChange={setLanguage}
                  options={optionsOf(PREFERRED_LANGUAGES, LANGUAGE_LABELS)}
                />
              </Field>
            </div>
            <Field label="Name" error={errors.name}>
              <Input
                placeholder="For example: Welcome message"
                autoComplete="off"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <TemplateTextField kind={kind} value={body} onChange={setBody} error={errors.body} />
          </DialogBody>
          {create.isError ? (
            <FormMessage>
              {templateFailureMessage(create.error, 'Could not create the template. Try again.')}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={create.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={create.isPending}>
              {create.isPending ? 'Creating' : 'Create template'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Installs our starting templates, which the consultancy edits and has its lawyer approve. */
export function InstallDefaultsDialog({ onClose }: { onClose: () => void }) {
  const refresh = useTemplateRefresh();
  const install = useMutation({
    mutationFn: installDefaultTemplates,
    onSuccess: async (result) => {
      toast.success(
        result.installed === 0
          ? 'All starting templates were already installed'
          : `${String(result.installed)} starting templates installed`,
      );
      await refresh();
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Install the starting templates?"
      description="Adds an English service agreement and other starting templates you do not have yet. They are a starting point, not an official format: fill in the bracketed lines, and have your lawyer approve the agreement before you use it."
      confirmLabel="Install templates"
      pendingLabel="Installing"
      pending={install.isPending}
      onConfirm={() => install.mutate()}
    >
      {install.isError ? (
        <FormMessage>
          {templateFailureMessage(install.error, 'Could not install the templates. Try again.')}
        </FormMessage>
      ) : null}
    </ConfirmDialog>
  );
}

/** Renames a template. The text and its versions do not change. */
export function RenameTemplateDialog({
  template,
  onClose,
}: {
  template: Template;
  onClose: () => void;
}) {
  const refresh = useTemplateRefresh();
  const [name, setName] = useState(template.name);
  const [error, setError] = useLiveErrors<string | undefined>(undefined, errorNow, [name]);
  const rename = useMutation({
    mutationFn: () => updateTemplate(template.id, { name: name.trim() }),
    onSuccess: async () => {
      toast.success('Template renamed');
      await refresh(template.id);
      onClose();
    },
  });
  /** The check on what is on screen now. */
  function errorNow(): string | undefined {
    return ShortTextSchema.safeParse(name).success ? undefined : 'Give the template a short name.';
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = errorNow();
    setError(problem);
    if (!problem) rename.mutate();
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !rename.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Rename template</DialogTitle>
            <DialogDescription>The text and its versions do not change.</DialogDescription>
          </DialogHeader>
          <Field label="Name" error={error}>
            <Input
              placeholder="For example: Welcome message"
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          {rename.isError ? (
            <FormMessage>
              {templateFailureMessage(rename.error, 'Could not rename the template. Try again.')}
            </FormMessage>
          ) : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={rename.isPending}>
              Cancel
            </Button>
            <Button type="submit" pending={rename.isPending}>
              {rename.isPending ? 'Saving' : 'Save name'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Archives a template so it is no longer offered, or brings it back. */
export function ArchiveTemplateDialog({
  template,
  onClose,
}: {
  template: Template;
  onClose: () => void;
}) {
  const refresh = useTemplateRefresh();
  const archiving = !template.archived;
  const change = useMutation({
    mutationFn: () => updateTemplate(template.id, { archived: archiving }),
    onSuccess: async () => {
      toast.success(archiving ? 'Template archived' : 'Template restored');
      await refresh(template.id);
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={archiving ? `Archive ${template.name}?` : `Restore ${template.name}?`}
      description={
        archiving
          ? 'It is no longer offered when generating an agreement. Agreements already generated from it do not change. You can restore it later.'
          : 'It is offered again when generating an agreement.'
      }
      confirmLabel={archiving ? 'Archive template' : 'Restore template'}
      pendingLabel={archiving ? 'Archiving' : 'Restoring'}
      tone={archiving ? 'destructive' : 'default'}
      pending={change.isPending}
      onConfirm={() => change.mutate()}
    >
      {change.isError ? (
        <FormMessage>
          {templateFailureMessage(change.error, 'Could not change the template. Try again.')}
        </FormMessage>
      ) : null}
    </ConfirmDialog>
  );
}
