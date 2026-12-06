import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { PageQuerySchema } from './pagination';
import { MemberRefSchema, PREFERRED_LANGUAGES, ShortTextSchema } from './records';

/**
 * Templates: agreement, receipt, letter and message text per organisation
 * (`/templates`). Each save is a new version; a generated agreement names
 * the version it used, so changing a template never rewrites a past agreement.
 *
 * Placeholders are `{{name}}`. Values are inserted as plain text, never as markup.
 */

export const TEMPLATE_KINDS = ['agreement', 'receipt', 'letter', 'message'] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

/** Placeholders every kind may use. */
const COMMON_PLACEHOLDERS = [
  'organisation.trading_name',
  'organisation.legal_name',
  'organisation.licence_number',
  'branch.name',
  'branch.address',
  'student.full_name',
  'student.phone',
  'student.email',
  'student.intake',
  'student.destination',
  'today.ad',
] as const;

/**
 * Written per student when the agreement is generated: what the 2083
 * regulations ask an agreement to state that differs by student.
 */
const AGREEMENT_PLACEHOLDERS = [
  'agreement.services',
  'agreement.fees',
  'agreement.institutions',
] as const;

export const TEMPLATE_PLACEHOLDERS = [...COMMON_PLACEHOLDERS, ...AGREEMENT_PLACEHOLDERS] as const;
export type TemplatePlaceholder = (typeof TEMPLATE_PLACEHOLDERS)[number];

/** Which placeholders each kind of template may use. */
export const PLACEHOLDERS_BY_KIND: Readonly<Record<TemplateKind, readonly TemplatePlaceholder[]>> =
  {
    agreement: TEMPLATE_PLACEHOLDERS,
    receipt: COMMON_PLACEHOLDERS,
    letter: COMMON_PLACEHOLDERS,
    message: COMMON_PLACEHOLDERS,
  };

// One greedy class between the braces, trimmed in code: a pattern that lets `\s*` and the name
// both match spaces backtracks quadratically on `{{` plus many spaces (CodeQL js/polynomial-redos).
const PLACEHOLDER_PATTERN = /\{\{([^{}]*)\}\}/g;

export type PlaceholderScan =
  { ok: true; placeholders: TemplatePlaceholder[] } | { ok: false; unknown: string[] };

function isPlaceholderFor(kind: TemplateKind, name: string): name is TemplatePlaceholder {
  return PLACEHOLDERS_BY_KIND[kind].some((placeholder) => placeholder === name);
}

/**
 * Lists the placeholders a template body uses, in first-use order.
 *
 * @param kind - The template kind, which decides the allowed placeholders
 * @param body - The template text
 * @returns The placeholders, or the names that are not allowed for this kind
 */
export function scanPlaceholders(kind: TemplateKind, body: string): PlaceholderScan {
  const found: TemplatePlaceholder[] = [];
  const unknown: string[] = [];
  for (const match of body.matchAll(PLACEHOLDER_PATTERN)) {
    const name = (match[1] ?? '').trim();
    if (!isPlaceholderFor(kind, name)) {
      if (!unknown.includes(name)) unknown.push(name);
    } else if (!found.includes(name)) {
      found.push(name);
    }
  }
  return unknown.length > 0 ? { ok: false, unknown } : { ok: true, placeholders: found };
}

export type RenderResult =
  { ok: true; text: string } | { ok: false; missing: TemplatePlaceholder[] };

/**
 * Fills a template's placeholders with plain text. A placeholder with no
 * value is reported, never left blank, so a document is not produced with
 * a hole where the law asks for a detail.
 *
 * @param body - The template text, already checked with scanPlaceholders
 * @param values - The value of each placeholder; absent or empty means not recorded
 * @returns The text, or the placeholders that have no value
 */
export function renderTemplate(
  body: string,
  values: Partial<Record<TemplatePlaceholder, string | null>>,
): RenderResult {
  const missing: TemplatePlaceholder[] = [];
  const text = body.replace(PLACEHOLDER_PATTERN, (whole, rawName: string) => {
    const name = TEMPLATE_PLACEHOLDERS.find((placeholder) => placeholder === rawName.trim());
    if (name === undefined) return whole;
    const value = values[name];
    if (value === undefined || value === null || value.trim() === '') {
      if (!missing.includes(name)) missing.push(name);
      return whole;
    }
    return value;
  });
  return missing.length > 0 ? { ok: false, missing } : { ok: true, text };
}

const TEMPLATE_BODY_MAX_LENGTH = 30_000;
const PER_STUDENT_TEXT_MAX_LENGTH = 5_000;

export const TemplateBodySchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(TEMPLATE_BODY_MAX_LENGTH));

/** Text written for one student's agreement: their services, fees or institutions. Personal. */
export const PerStudentTextSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(PER_STUDENT_TEXT_MAX_LENGTH));

export const TemplateParamsSchema = z.strictObject({ templateId: ObjectIdSchema });

export const TemplateListQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  kind: z.optional(z.enum(TEMPLATE_KINDS)),
  /** `true` lists archived templates as well. */
  includeArchived: z.optional(z.enum(['true', 'false'])),
});

export const CreateTemplateBodySchema = z.strictObject({
  kind: z.enum(TEMPLATE_KINDS),
  name: ShortTextSchema,
  language: z.enum(PREFERRED_LANGUAGES),
  body: TemplateBodySchema,
});

export const NewTemplateVersionBodySchema = z.strictObject({ body: TemplateBodySchema });

export const UpdateTemplateBodySchema = z
  .strictObject({
    name: z.optional(ShortTextSchema),
    archived: z.optional(z.boolean()),
  })
  .check(z.refine((body) => Object.keys(body).length > 0, 'Send at least one field to change'));

export const TemplateListItemSchema = z.object({
  id: z.string(),
  kind: z.enum(TEMPLATE_KINDS),
  name: z.string(),
  language: z.enum(PREFERRED_LANGUAGES),
  currentVersion: z.number(),
  /** Installed from our defaults. A default is a starting point the consultancy's lawyer reviews. */
  isDefault: z.boolean(),
  archived: z.boolean(),
  updatedAt: z.string(),
});

export const TemplateSchema = z.object({
  ...TemplateListItemSchema.shape,
  body: z.string(),
  placeholders: z.array(z.string()),
  versionCreatedAt: z.string(),
  versionCreatedBy: z.nullable(MemberRefSchema),
});

export const TemplateVersionSchema = z.object({
  version: z.number(),
  placeholders: z.array(z.string()),
  createdAt: z.string(),
  createdBy: z.nullable(MemberRefSchema),
});

export const TemplateVersionsQuerySchema = PageQuerySchema;

export const TemplateChangeResultSchema = z.object({ templateId: z.string(), version: z.number() });
export const InstallDefaultTemplatesResultSchema = z.object({ installed: z.number() });

export type CreateTemplateBody = z.infer<typeof CreateTemplateBodySchema>;
export type UpdateTemplateBody = z.infer<typeof UpdateTemplateBodySchema>;
export type TemplateListQuery = z.infer<typeof TemplateListQuerySchema>;
export type TemplateListItem = z.infer<typeof TemplateListItemSchema>;
export type Template = z.infer<typeof TemplateSchema>;
export type TemplateVersion = z.infer<typeof TemplateVersionSchema>;
