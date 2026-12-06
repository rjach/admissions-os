import * as z from 'zod/mini';
import { EmailSchema } from './auth';
import { ObjectIdSchema } from './ids';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from './pagination';

/**
 * Building blocks shared by leads, students and tasks. Values only: no
 * country figures live here (those are in the packs).
 */

const NAME_MAX_LENGTH = 200;
const PHONE_MIN_LENGTH = 6;
const PHONE_MAX_LENGTH = 25;
const SHORT_TEXT_MAX_LENGTH = 200;
const NOTE_MAX_LENGTH = 5000;
const SEARCH_MIN_LENGTH = 2;
const SEARCH_MAX_LENGTH = 100;
const MIN_PAGE_SIZE = 1;
const WHOLE_NUMBER_STEP = 1;
const INTAKE_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
// Digits with the separators people type: spaces, hyphens, brackets, dots and a leading plus.
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const PHONE_PATTERN = /^\+?[\d\s().-]+$/;

/**
 * Destinations the product serves. Australia only in Release 1
 * (`docs/00-vision-and-scope.md`, "Out of scope for now").
 */
export const DESTINATION_COUNTRIES = ['AU'] as const;

export const STUDY_LEVELS = [
  'english',
  'vocational',
  'diploma',
  'bachelor',
  'master',
  'doctorate',
  'other',
] as const;

/** Languages a student reads the portal and messages in. */
export const PREFERRED_LANGUAGES = ['en', 'ne'] as const;

/** A person's name as they gave it. Personal data. */
export const FullNameSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(NAME_MAX_LENGTH));

/** A phone number as typed. Matching uses a digits-only key made on the server. */
export const PhoneSchema = z
  .string()
  .check(
    z.trim(),
    z.minLength(PHONE_MIN_LENGTH),
    z.maxLength(PHONE_MAX_LENGTH),
    z.regex(PHONE_PATTERN, 'Expected a phone number'),
  );

/** The intake a student is aiming for, as a month: `2027-02`. */
export const IntakeSchema = z
  .string()
  .check(z.regex(INTAKE_PATTERN, 'Expected a month as YYYY-MM'));

/** A short line of text such as a next action or a task title. Can name people, so personal. */
export const ShortTextSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(SHORT_TEXT_MAX_LENGTH));

/** Free text in a note. Personal data. */
export const NoteTextSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(NOTE_MAX_LENGTH));

/** An email, or null to clear it. Personal data. */
export const EmailOrNullSchema = z.nullable(EmailSchema);

function isRealDate(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

/** A calendar date, `YYYY-MM-DD`, read as midnight UTC. */
export const DateOnlySchema = z
  .string()
  .check(
    z.regex(DATE_ONLY_PATTERN, 'Expected a date as YYYY-MM-DD'),
    z.refine(isRealDate, 'Expected a real date'),
  );

/** A UTC timestamp, `2026-12-06T10:00:00.000Z`. */
export const TimestampSchema = z.iso.datetime();

/** What someone typed in a search box. Sent only in a request body, never in a URL. */
export const SearchTextSchema = z
  .string()
  .check(z.trim(), z.minLength(SEARCH_MIN_LENGTH), z.maxLength(SEARCH_MAX_LENGTH));

/** The page size, as in PageQuerySchema, for bodies that carry their own paging. */
export const PageLimitSchema = z._default(
  z.coerce
    .number()
    .check(z.multipleOf(WHOLE_NUMBER_STEP), z.gte(MIN_PAGE_SIZE), z.lte(MAX_PAGE_SIZE)),
  DEFAULT_PAGE_SIZE,
);

/** A colleague, as shown beside a record: their membership ID and the name this organisation uses. */
export const MemberRefSchema = z.object({ id: z.string(), name: z.string() });

export type MemberRef = z.infer<typeof MemberRefSchema>;

export const NOTE_KINDS = ['note', 'advice', 'contact'] as const;
/** Kinds a person writes directly. `contact` notes come from recording a lead contact. */
export const WRITABLE_NOTE_KINDS = ['note', 'advice'] as const;

/**
 * An internal note or a record of advice given. Immutable once saved:
 * a correction is a new note. Advice notes are the owner's defence if a
 * student later says they were misled (`docs/03-workflows.md`, step 2).
 */
export const NoteSchema = z.object({
  id: z.string(),
  kind: z.enum(NOTE_KINDS),
  text: z.string(),
  author: z.nullable(MemberRefSchema),
  createdAt: z.string(),
});

export const CreateNoteBodySchema = z.strictObject({
  kind: z.enum(WRITABLE_NOTE_KINDS),
  text: NoteTextSchema,
});

export const NoteChangeResultSchema = z.object({ noteId: z.string() });

export type Note = z.infer<typeof NoteSchema>;
export type CreateNoteBody = z.infer<typeof CreateNoteBodySchema>;

/** An optional reference to a colleague. Null clears it. */
export const OptionalMemberIdSchema = z.nullable(ObjectIdSchema);
