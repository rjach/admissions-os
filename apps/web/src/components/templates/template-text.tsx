import {
  PLACEHOLDERS_BY_KIND,
  scanPlaceholders,
  TemplateBodySchema,
  type TemplateKind,
} from '@aos/shared';
import { Field, Textarea } from '@aos/ui';
import { ApiError } from '@/lib/api-client';
import { PLACEHOLDER_LABELS } from '@/lib/document-labels';
import { failureSentence } from '@/lib/restricted-errors';

/**
 * Checks template text before it is sent: not empty, not too long, and only
 * placeholders this kind of template may use. The API checks again, and
 * also refuses promised outcomes and verdicts on documents.
 *
 * @returns The sentence to show under the field, or undefined when the text is fine
 */
export function templateTextError(kind: TemplateKind, body: string): string | undefined {
  if (!body.trim()) return 'Write the template text.';
  if (!TemplateBodySchema.safeParse(body).success) return 'This text is too long for one template.';
  const scan = scanPlaceholders(kind, body);
  if (!scan.ok) {
    return `Not a placeholder for this kind of template: ${scan.unknown.map((name) => `{{${name}}}`).join(', ')}. Use one from the list below.`;
  }
  return undefined;
}

/** The sentence for a template change the API refused. */
export function templateFailureMessage(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback;
  if (error.code === 'invalid_input' && error.issues?.some((issue) => issue.path === 'body.body')) {
    return 'The text uses a placeholder that does not exist, or wording we never send: a promised outcome, a prediction, or a judgement on whether a document or a person is genuine.';
  }
  if (error.code === 'conflict')
    return 'Someone changed this template meanwhile. Reload and try again.';
  if (error.code === 'forbidden') return 'Only the owner can change templates.';
  return failureSentence(error, fallback);
}

/** The text of a template, with the placeholders this kind may use listed under it. */
export function TemplateTextField({
  kind,
  value,
  onChange,
  error,
}: {
  kind: TemplateKind;
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
}) {
  return (
    <div className="grid gap-3">
      <Field
        label="Text"
        hint="Plain text. Placeholders in double braces are filled for each student, as plain text."
        error={error}
      >
        <Textarea
          placeholder="Write the template text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="min-h-64 font-mono text-[13px] leading-relaxed"
          spellCheck
        />
      </Field>
      <details className="text-[13px]">
        <summary className="text-primary-ink cursor-pointer font-medium">
          Placeholders you can use
        </summary>
        <dl className="mt-2 grid gap-1.5 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-4">
          {PLACEHOLDERS_BY_KIND[kind].map((placeholder) => (
            <div key={placeholder} className="contents">
              <dt className="font-mono text-xs">{`{{${placeholder}}}`}</dt>
              <dd className="text-muted-foreground">{PLACEHOLDER_LABELS[placeholder]}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
