import { ORGANISATION_EXPORT_SEALED_FOLDER } from '@aos/shared';
import { openField, type FieldKey } from '../../platform/field-encryption';

/**
 * Sealed values in the full export, when the owner includes them (founder,
 * 10 December 2026). Each sealed column is opened with `openField`, the same
 * call and binding the owning module uses for its recorded reveal: there is no
 * other key and no other way to open them.
 *
 * The binding (`model`, `field`) must match what the owning module sealed with.
 * Each row names where that is set; a wrong binding opens nothing, and the
 * value is listed as not opened in `manifest.json` rather than guessed.
 */

export interface SealedColumn {
  /** The column in the schema, for example `passportNumberSealed`. */
  column: string;
  /** The key written into the sealed file for this value. */
  name: string;
  /** The `field` of the binding the owning module seals with. */
  bindingField: string;
  /** Whether the module sealed JSON (written as JSON) or a plain string. */
  json: boolean;
}

/** By model: every `sealed_sensitive` column, as its module seals it. */
export const SEALED_EXPORT_FIELDS: Readonly<Record<string, readonly SealedColumn[]>> = {
  // modules/students/students.service.ts: STUDENT_MODEL with the SensitiveStudentField.
  Student: [
    { column: 'dateOfBirthSealed', name: 'dateOfBirth', bindingField: 'dateOfBirth', json: false },
    {
      column: 'passportNumberSealed',
      name: 'passportNumber',
      bindingField: 'passportNumber',
      json: false,
    },
  ],
  // modules/documents/checklist.service.ts: CHECKLIST_MODEL, FACTS_FIELD.
  DocumentChecklist: [{ column: 'factsSealed', name: 'facts', bindingField: 'facts', json: true }],
  // modules/documents/document-ai-records.ts: EXTRACTION_BINDING and FINDING_BINDING.
  DocumentExtraction: [
    { column: 'valuesSealed', name: 'values', bindingField: 'valuesSealed', json: true },
  ],
  DocumentFinding: [
    { column: 'valuesSealed', name: 'values', bindingField: 'valuesSealed', json: true },
  ],
  // modules/visa/visa.service.ts: VISA_CASE_MODEL, HEALTH_FIELD and REFUSAL_FIELD.
  VisaCase: [
    {
      column: 'healthExaminationSealed',
      name: 'healthExamination',
      bindingField: 'healthExamination',
      json: true,
    },
    { column: 'refusalSealed', name: 'refusal', bindingField: 'refusal', json: true },
  ],
  // modules/visa/funds-worksheet.service.ts: WORKSHEET_MODEL, AMOUNTS_FIELD.
  FundsWorksheet: [
    { column: 'amountsSealed', name: 'amounts', bindingField: 'amounts', json: true },
  ],
  // modules/portal/portal-profile.service.ts: PROFILE_MODEL, VISA_HISTORY_FIELD.
  StudentProfile: [
    {
      column: 'visaHistorySealed',
      name: 'visaHistory',
      bindingField: 'visaHistory',
      json: true,
    },
  ],
};

/** The models with sealed values, in the order their files are written. */
export const SEALED_EXPORT_MODELS: readonly string[] = Object.keys(SEALED_EXPORT_FIELDS);

/** The zip path of a model's sealed values. */
export function sealedFileName(model: string): string {
  return `${ORGANISATION_EXPORT_SEALED_FOLDER}/${model}.json`;
}

/** A value that did not open: which record and which value. Never the sealed text. */
export interface UnopenedValue {
  model: string;
  id: string;
  name: string;
}

/**
 * Opens one row's sealed values.
 *
 * @param key - The field key
 * @param orgId - The export's organisation: a value sealed for another one does not open
 * @param model - A model in SEALED_EXPORT_FIELDS
 * @param row - The row's ID and sealed columns
 * @param unopened - Collects values that did not open
 * @returns The opened values by name, or null when none opened
 */
export function openSealedRow(
  key: FieldKey,
  orgId: string,
  model: string,
  row: Record<string, unknown>,
  unopened: UnopenedValue[],
): Record<string, unknown> | null {
  const id = String(row.id);
  const opened: Record<string, unknown> = {};
  let any = false;
  for (const column of SEALED_EXPORT_FIELDS[model] ?? []) {
    const sealed = row[column.column];
    if (typeof sealed !== 'string') continue;
    try {
      const text = openField(key, sealed, { orgId, model, field: column.bindingField });
      opened[column.name] = column.json ? (JSON.parse(text) as unknown) : text;
      any = true;
    } catch {
      // The cause is dropped: it says nothing a person can use, and the value stays sealed.
      unopened.push({ model, id, name: column.name });
    }
  }
  return any ? opened : null;
}

/** The `select` that reads a model's ID and sealed columns. */
export function sealedSelectOf(model: string): Record<string, true> {
  const select: Record<string, true> = { id: true };
  for (const column of SEALED_EXPORT_FIELDS[model] ?? []) select[column.column] = true;
  return select;
}
