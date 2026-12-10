import {
  UpdatePortalProfileBodySchema,
  type PortalProfile,
  type UpdatePortalProfileBody,
  type VisaHistoryEntry,
} from '@aos/shared';

/*
  The profile form holds every value as the text the student typed, and turns
  it into the API's body on save. Checking goes through the same schema the
  API uses, so the form and the server agree on what is valid.
*/

type Outcome = VisaHistoryEntry['outcome'];

/** A row being edited. `rowKey` only tells React rows apart; it is never sent. */
interface DraftRow {
  rowKey: number;
}
export interface SponsorRow extends DraftRow {
  name: string;
  relationship: string;
  phone: string;
}
export interface EducationRow extends DraftRow {
  level: string;
  institution: string;
  yearCompleted: string;
  result: string;
}
export interface WorkRow extends DraftRow {
  employer: string;
  role: string;
  from: string;
  to: string;
}
export interface TestRow extends DraftRow {
  testName: string;
  takenOn: string;
  score: string;
}
export interface TravelRow extends DraftRow {
  country: string;
  purpose: string;
  year: string;
}
export interface VisaRow extends DraftRow {
  country: string;
  visaType: string;
  year: string;
  outcome: Outcome | '';
  refusalNote: string;
}

export interface ProfileDraft {
  sponsors: SponsorRow[];
  education: EducationRow[];
  work: WorkRow[];
  tests: TestRow[];
  travel: TravelRow[];
  visaHistory: VisaRow[];
}

export type ProfileList = keyof ProfileDraft;

/** Field errors keyed `list.index.field`, such as `work.0.to`. */
export type DraftErrors = Record<string, string>;

const YEAR = /^\d{4}$/;
const MONTH_FIELDS = new Set(['from', 'to']);
const YEAR_FIELDS = new Set(['year', 'yearCompleted']);

let nextRowKey = 0;
/** A fresh key for a row added on screen. */
export function newRowKey(): number {
  nextRowKey += 1;
  return nextRowKey;
}

const text = (value: string | null) => value ?? '';
const yearText = (value: number | null) => (value === null ? '' : String(value));

/** The saved profile as editable text. */
export function toDraft(profile: PortalProfile): ProfileDraft {
  return {
    sponsors: profile.sponsors.map((row) => ({ rowKey: newRowKey(), ...row })),
    education: profile.education.map((row) => ({
      rowKey: newRowKey(),
      level: row.level,
      institution: row.institution,
      yearCompleted: yearText(row.yearCompleted),
      result: text(row.result),
    })),
    work: profile.work.map((row) => ({ rowKey: newRowKey(), ...row, to: text(row.to) })),
    tests: profile.tests.map((row) => ({ rowKey: newRowKey(), ...row })),
    travel: profile.travel.map((row) => ({
      rowKey: newRowKey(),
      ...row,
      year: yearText(row.year),
    })),
    visaHistory: profile.visaHistory.map((row) => ({
      rowKey: newRowKey(),
      ...row,
      year: yearText(row.year),
      refusalNote: text(row.refusalNote),
    })),
  };
}

/** An empty row for each list, for the Add button. */
export const EMPTY_ROWS: { [List in ProfileList]: () => ProfileDraft[List][number] } = {
  sponsors: () => ({ rowKey: newRowKey(), name: '', relationship: '', phone: '' }),
  education: () => ({
    rowKey: newRowKey(),
    level: '',
    institution: '',
    yearCompleted: '',
    result: '',
  }),
  work: () => ({ rowKey: newRowKey(), employer: '', role: '', from: '', to: '' }),
  tests: () => ({ rowKey: newRowKey(), testName: '', takenOn: '', score: '' }),
  travel: () => ({ rowKey: newRowKey(), country: '', purpose: '', year: '' }),
  visaHistory: () => ({
    rowKey: newRowKey(),
    country: '',
    visaType: '',
    year: '',
    outcome: '',
    refusalNote: '',
  }),
};

/** Text for a year field: a whole number when it looks like a year, else the text, so the schema refuses it. */
function year(value: string): number | string {
  const trimmed = value.trim();
  return YEAR.test(trimmed) ? Number(trimmed) : trimmed;
}

const optionalYear = (value: string) => (value.trim() === '' ? null : year(value));
const optionalText = (value: string) => (value.trim() === '' ? null : value);

/** The draft in the API's shape, before checking. */
function toCandidate(draft: ProfileDraft): unknown {
  return {
    sponsors: draft.sponsors.map(({ name, relationship, phone }) => ({
      name,
      relationship,
      phone,
    })),
    education: draft.education.map((row) => ({
      level: row.level,
      institution: row.institution,
      yearCompleted: optionalYear(row.yearCompleted),
      result: optionalText(row.result),
    })),
    work: draft.work.map((row) => ({
      employer: row.employer,
      role: row.role,
      from: row.from.trim(),
      to: optionalText(row.to.trim()),
    })),
    tests: draft.tests.map(({ testName, takenOn, score }) => ({ testName, takenOn, score })),
    travel: draft.travel.map((row) => ({
      country: row.country,
      purpose: row.purpose,
      year: year(row.year),
    })),
    visaHistory: draft.visaHistory.map((row) => ({
      country: row.country,
      visaType: row.visaType,
      year: year(row.year),
      outcome: row.outcome,
      refusalNote: row.outcome === 'refused' ? optionalText(row.refusalNote) : null,
    })),
  };
}

/** The sentence for one refused field. */
export type IssueWords = 'required' | 'year' | 'month' | 'order';

/**
 * Which words to show for a refused field, from its path and the kind of refusal.
 *
 * @param path - The issue's path inside the body, such as `["work", 0, "to"]`
 * @param code - The schema's issue code
 */
export function issueWords(path: readonly PropertyKey[], code: string): IssueWords {
  const field = String(path.at(-1));
  if (code === 'custom' && field === 'to') return 'order';
  if (YEAR_FIELDS.has(field)) return 'year';
  if (MONTH_FIELDS.has(field) && code !== 'too_small') return 'month';
  return 'required';
}

export type DraftCheck =
  { ok: true; body: UpdatePortalProfileBody } | { ok: false; errors: Record<string, IssueWords> };

/**
 * Turns the draft into the body the API takes, or says which fields to fix.
 *
 * @returns The body, or the refused fields keyed `list.index.field`
 */
export function checkDraft(draft: ProfileDraft): DraftCheck {
  const parsed = UpdatePortalProfileBodySchema.safeParse(toCandidate(draft));
  if (parsed.success) return { ok: true, body: parsed.data };
  const errors: Record<string, IssueWords> = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path.map(String).join('.');
    errors[key] ??= issueWords(issue.path, issue.code);
  }
  return { ok: false, errors };
}
