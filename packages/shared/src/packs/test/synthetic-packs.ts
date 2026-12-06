import { CORRIDORS_DIRECTORY, type RawPackDirectory } from '../library';

/**
 * A small, valid, invented pack tree: source pack `xs`, destination pack `xd`
 * and their corridor `xs-xd`. Nothing in it is a real country, figure or rule.
 * Tests change one thing and expect exactly one issue.
 */

type JsonObject = Record<string, unknown>;

export interface SyntheticPackFiles {
  files: Record<string, JsonObject | JsonObject[]>;
  /** Raw text that replaces or adds a file, for broken JSON and unknown files. */
  rawText: Record<string, string>;
  omit: string[];
}

export interface SyntheticTree {
  countries: Record<string, SyntheticPackFiles>;
  corridors: Record<string, SyntheticPackFiles>;
}

const RETRIEVED_ON = '2026-12-01';

function manifest(code: string, kind: string): JsonObject {
  return {
    code,
    kind,
    name_en: `Synthetic ${kind} pack`,
    version: '1.0.0',
    status: 'draft',
    effective_from: null,
    reviewed_by: null,
    reviewed_on: null,
    next_review: '2027-01-01',
    ...(kind === 'corridor' ? { source: 'xs', destination: 'xd' } : { currency: 'XXX' }),
  };
}

function source(id: string, type: string): JsonObject {
  return {
    id,
    title_en: `Synthetic ${type} source ${id}`,
    type,
    urls: type === 'practice' ? [] : [`https://example.invalid/${id}`],
    retrieved_on: RETRIEVED_ON,
  };
}

function documentType(code: string, translationRequired = false): JsonObject {
  return {
    code,
    name_en: `Synthetic document ${code}`,
    languages: ['en'],
    translation_required: translationRequired,
  };
}

function rule(
  id: string,
  documentTypeCode: string,
  sourceId: string,
  confidence: string,
  extra: JsonObject = {},
): JsonObject {
  return {
    id,
    require: { document_type: documentTypeCode },
    reason_en: `Synthetic reason for ${id}.`,
    source_ids: [sourceId],
    retrieved_on: RETRIEVED_ON,
    confidence,
    ...extra,
  };
}

function figure(code: string, sourceId: string, confidence: string): JsonObject {
  return {
    code,
    label_en: `Synthetic figure ${code}`,
    value: { kind: 'money', amount_minor: 100, currency: 'XXX' },
    source_ids: [sourceId],
    retrieved_on: RETRIEVED_ON,
    confidence,
  };
}

function behaviourRule(code: string, sourceId: string, confidence: string): JsonObject {
  return {
    code,
    rule_en: `Synthetic rule ${code}.`,
    source_ids: [sourceId],
    retrieved_on: RETRIEVED_ON,
    confidence,
  };
}

function pack(files: Record<string, JsonObject | JsonObject[]>): SyntheticPackFiles {
  return { files, rawText: {}, omit: [] };
}

/**
 * Builds a fresh synthetic tree. Each call returns new objects, so a test may change them freely.
 *
 * @returns A tree that parsePackLibrary accepts without issues
 */
export function syntheticTree(): SyntheticTree {
  return {
    countries: {
      xs: pack({
        'pack.json': manifest('xs', 'source'),
        'sources.json': [source('XS1', 'primary')],
        'stages.json': [{ track: 'permit', code: 'applied', name_en: 'Applied' }],
        'document-types.json': [
          documentType('xs.identity'),
          documentType('xs.loan_deed', true),
          documentType('xs.work_letter'),
        ],
        'checklist-rules.json': [rule('xs-identity', 'xs.identity', 'XS1', 'H')],
        'figures.json': [figure('xs.fee', 'XS1', 'H')],
        'agent-rules.json': [behaviourRule('xs.duty', 'XS1', 'H')],
      }),
      xd: pack({
        'pack.json': manifest('xd', 'destination'),
        'sources.json': [source('XD1', 'secondary')],
        'stages.json': [{ track: 'visa', code: 'lodged', name_en: 'Lodged' }],
        'document-types.json': [documentType('xd.insurance')],
        'checklist-rules.json': [rule('xd-insurance', 'xd.insurance', 'XD1', 'M')],
        'figures.json': [figure('xd.charge', 'XD1', 'M')],
        'agent-rules.json': [behaviourRule('xd.no-guarantee', 'XD1', 'M')],
      }),
    },
    corridors: {
      'xs-xd': pack({
        'pack.json': manifest('xs-xd', 'corridor'),
        'sources.json': [source('XSD-PRACTICE', 'practice')],
        'checklist-rules.json': [
          rule('xs-xd-loan-deed', 'xs.loan_deed', 'XSD-PRACTICE', 'L', {
            when: { fact: 'funding.route', op: 'in', value: ['loan', 'mixed'] },
          }),
          rule('xs-xd-identity-translation', 'xs.identity', 'XSD-PRACTICE', 'L', {
            require: { document_type: 'xs.identity', with_translation: true },
          }),
          rule('xs-xd-identity-if-married', 'xs.identity', 'XSD-PRACTICE', 'L', {
            when: { fact: 'marital_status', op: '==', value: 'married' },
          }),
          rule('xs-xd-work-letter', 'xs.work_letter', 'XD1', 'M', {
            when: {
              all: [
                { fact: 'study_gap.months', op: '>', value: 0 },
                { fact: 'employment.has_history', op: '==', value: true },
              ],
            },
          }),
        ],
      }),
    },
  };
}

function toDirectory(directory: string, packFiles: SyntheticPackFiles): RawPackDirectory {
  const files = new Map<string, string>();
  for (const [name, content] of Object.entries(packFiles.files)) {
    if (!packFiles.omit.includes(name)) files.set(name, JSON.stringify(content));
  }
  for (const [name, text] of Object.entries(packFiles.rawText)) files.set(name, text);
  return { directory, files };
}

/**
 * Turns a synthetic tree into the directories parsePackLibrary reads.
 *
 * @param tree - From syntheticTree, possibly changed by a test
 * @returns Country and corridor directories with their file text
 */
export function toDirectories(tree: SyntheticTree): {
  countries: RawPackDirectory[];
  corridors: RawPackDirectory[];
} {
  return {
    countries: Object.entries(tree.countries).map(([code, files]) => toDirectory(code, files)),
    corridors: Object.entries(tree.corridors).map(([code, files]) =>
      toDirectory(`${CORRIDORS_DIRECTORY}/${code}`, files),
    ),
  };
}
