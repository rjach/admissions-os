import { PerStudentTextSchema, type GenerateAgreementBody } from '@aos/shared';
import {
  Button,
  buttonVariants,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FormMessage,
  Select,
  Textarea,
  toast,
  useLiveErrors,
} from '@aos/ui';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { generateAgreement } from '@/lib/agreements-actions';
import { ApiError } from '@/lib/api-client';
import { PLACEHOLDER_LABELS } from '@/lib/document-labels';
import { templateListQueryOptions, templateQueryOptions } from '@/lib/templates-api';
import { failureSentence } from '@/lib/restricted-errors';

/** The parts of an agreement written for each student, and the placeholder each fills. */
const PER_STUDENT_PARTS = [
  {
    key: 'services',
    example: 'One service per line',
    placeholder: 'agreement.services',
    label: 'Services for this student',
    hint: 'What your consultancy will do for this student, as agreed with them.',
  },
  {
    key: 'fees',
    example: 'One fee per line: name, amount and due date',
    placeholder: 'agreement.fees',
    label: 'Fees for this student',
    hint: 'Each fee, its amount and when it is due, as on your published fee schedule.',
  },
  {
    key: 'institutions',
    example: 'One institution and course per line',
    placeholder: 'agreement.institutions',
    label: 'Institutions',
    hint: 'The institutions and courses you will apply to on the student’s behalf.',
  },
] as const;

type PartKey = (typeof PER_STUDENT_PARTS)[number]['key'];
type AgreementErrors = Partial<Record<PartKey | 'template', string>>;
const AGREEMENT_FILTERS = { kind: 'agreement' } as const;

/** Names the details the API said are not recorded, such as the student's phone. */
function missingDetails(error: unknown): string[] {
  if (!(error instanceof ApiError) || error.code !== 'invalid_input') return [];
  return (error.issues ?? [])
    .filter((issue) => issue.path.startsWith('placeholder.'))
    .map((issue) => {
      const name = issue.path.slice('placeholder.'.length);
      return (
        Object.entries(PLACEHOLDER_LABELS).find(([placeholder]) => placeholder === name)?.[1] ??
        name
      );
    });
}

function failureMessage(error: unknown): string {
  const missing = missingDetails(error);
  if (missing.length > 0) {
    return `These details are not recorded yet: ${missing.join(', ').toLowerCase()}. Record them, then generate again.`;
  }
  if (error instanceof ApiError && error.code === 'invalid_input') {
    return 'The agreement text has wording we never send: a promised outcome or a judgement on a document. Ask the owner to correct the template.';
  }
  if (error instanceof ApiError && error.code === 'not_found') {
    return 'This template is no longer available. Choose another.';
  }
  return failureSentence(error, 'Could not generate the agreement. Try again.');
}

/**
 * Generates the student's service agreement from an agreement template. The
 * parts the law asks to be written for each student (services, fees,
 * institutions) are asked for only when the chosen template uses them.
 */
export function GenerateAgreementDialog({
  studentId,
  replacing,
  onClose,
  onChanged,
}: {
  studentId: string;
  /** True when an open agreement exists and will be replaced. */
  replacing: boolean;
  onClose: () => void;
  onChanged: () => Promise<unknown>;
}) {
  const templates = useInfiniteQuery(templateListQueryOptions(AGREEMENT_FILTERS));
  const [templateId, setTemplateId] = useState('');
  const template = useQuery({ ...templateQueryOptions(templateId), enabled: templateId !== '' });
  const [parts, setParts] = useState<Record<PartKey, string>>({
    services: '',
    fees: '',
    institutions: '',
  });
  const generate = useMutation({
    mutationFn: (body: GenerateAgreementBody) => generateAgreement(studentId, body),
    onSuccess: async () => {
      toast.success('Agreement generated');
      await onChanged();
      onClose();
    },
  });

  const options = (templates.data?.pages.flatMap((page) => page.items) ?? []).map((item) => ({
    value: item.id,
    label: item.name,
    description: `Version ${String(item.currentVersion)}`,
  }));
  const usedParts = PER_STUDENT_PARTS.filter((part) =>
    template.data?.placeholders.includes(part.placeholder),
  );
  const [errors, setErrors] = useLiveErrors<AgreementErrors>({}, errorsNow, [templateId, parts]);

  /** The form's checks on what is on screen now. */
  function errorsNow(): AgreementErrors {
    const next: AgreementErrors = {};
    if (!templateId) next.template = 'Choose a template.';
    for (const part of usedParts) {
      if (PerStudentTextSchema.safeParse(parts[part.key]).success) continue;
      next[part.key] = parts[part.key].trim() ? 'This is too long.' : 'Write this part.';
    }
    return next;
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = errorsNow();
    const body: GenerateAgreementBody = { templateId };
    for (const part of usedParts) {
      const parsed = PerStudentTextSchema.safeParse(parts[part.key]);
      if (parsed.success) body[part.key] = parsed.data;
    }
    setErrors(next);
    if (Object.keys(next).length === 0) generate.mutate(body);
  }

  const noTemplates = templates.isSuccess && options.length === 0;

  return (
    <Dialog open onOpenChange={(open) => !open && !generate.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form noValidate onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Generate the service agreement</DialogTitle>
            <DialogDescription>
              {replacing
                ? 'The agreement not yet signed is replaced by this one. It stays in the history.'
                : 'Filled from the template with the student’s details. You hand it to the student yourself; nothing is sent from here.'}
            </DialogDescription>
          </DialogHeader>
          {noTemplates ? (
            <div className="grid gap-3 text-[13px]">
              <p>There is no agreement template yet. The owner adds one on the templates page.</p>
              <Link
                to="/templates"
                className={buttonVariants({ variant: 'secondary', size: 'sm' })}
              >
                Open templates
              </Link>
            </div>
          ) : (
            <DialogBody>
              <Field label="Template" error={errors.template}>
                <Select
                  value={templateId}
                  onChange={setTemplateId}
                  options={options}
                  placeholder={templates.isPending ? 'Loading templates' : 'Choose a template'}
                  disabled={templates.isPending}
                />
              </Field>
              {templates.isError ? (
                <FormMessage>Could not load the templates. Close and try again.</FormMessage>
              ) : null}
              {template.isError ? (
                <FormMessage>Could not load this template. Choose it again.</FormMessage>
              ) : null}
              {usedParts.map((part) => (
                <Field key={part.key} label={part.label} hint={part.hint} error={errors[part.key]}>
                  <Textarea
                    placeholder={part.example}
                    value={parts[part.key]}
                    onChange={(event) => {
                      const value = event.target.value;
                      setParts((previous) => ({ ...previous, [part.key]: value }));
                    }}
                  />
                </Field>
              ))}
            </DialogBody>
          )}
          {generate.isError ? <FormMessage>{failureMessage(generate.error)}</FormMessage> : null}
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} disabled={generate.isPending}>
              Cancel
            </Button>
            {noTemplates ? null : (
              <Button
                type="submit"
                pending={generate.isPending}
                disabled={templateId !== '' && template.isPending}
              >
                {generate.isPending ? 'Generating' : 'Generate agreement'}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
