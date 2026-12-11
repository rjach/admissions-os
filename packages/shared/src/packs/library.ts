import * as z from 'zod/mini';
import english from 'zod/v4/locales/en.js';
import { type Condition, compileCondition } from './conditions';
import {
  BehaviourRuleSchema,
  EnglishScoreSchema,
  type EnglishScore,
  type BehaviourRule,
  type Confidence,
  CorridorManifestSchema,
  type CorridorManifest,
  CountryManifestSchema,
  type CountryManifest,
  DocumentTypeSchema,
  type DocumentType,
  FigureSchema,
  type Figure,
  RawChecklistRuleSchema,
  type RawChecklistRule,
  SourceSchema,
  type Source,
  StageSchema,
  type Stage,
} from './schemas';

/** One problem in one pack file. `path` is a JSON path inside the file, `$` for the whole file. */
export interface PackIssue {
  file: string;
  path: string;
  message: string;
}

/** A pack directory as read from disk: file names mapped to their text. */
export interface RawPackDirectory {
  /** Path relative to the packs root, for example `au` or `corridors/np-au`. */
  directory: string;
  files: ReadonlyMap<string, string>;
}

export interface ChecklistRule extends Omit<RawChecklistRule, 'when'> {
  when: Condition | undefined;
}

export interface CountryPack {
  manifest: CountryManifest;
  sources: Source[];
  stages: Stage[];
  documentTypes: DocumentType[];
  checklistRules: ChecklistRule[];
  figures: Figure[];
  agentRules: BehaviourRule[];
  applicationRules: BehaviourRule[];
  englishScores: EnglishScore[];
}

export interface CorridorOverlay {
  manifest: CorridorManifest;
  sources: Source[];
  checklistRules: ChecklistRule[];
  figures: Figure[];
}

export interface PackLibrary {
  countries: ReadonlyMap<string, CountryPack>;
  corridors: ReadonlyMap<string, CorridorOverlay>;
}

export type PackLibraryResult =
  { ok: true; library: PackLibrary } | { ok: false; issues: PackIssue[] };

export const CORRIDORS_DIRECTORY = 'corridors';

const FILE = {
  manifest: 'pack.json',
  sources: 'sources.json',
  stages: 'stages.json',
  documentTypes: 'document-types.json',
  checklistRules: 'checklist-rules.json',
  figures: 'figures.json',
  agentRules: 'agent-rules.json',
  applicationRules: 'application-rules.json',
  englishScores: 'english-scores.json',
} as const;

const COUNTRY_REQUIRED_FILES: readonly string[] = [
  FILE.manifest,
  FILE.sources,
  FILE.stages,
  FILE.documentTypes,
  FILE.checklistRules,
  FILE.figures,
  FILE.agentRules,
];
const COUNTRY_OPTIONAL_FILES: readonly string[] = [FILE.applicationRules, FILE.englishScores];
const CORRIDOR_REQUIRED_FILES: readonly string[] = [FILE.manifest, FILE.checklistRules];
const CORRIDOR_OPTIONAL_FILES: readonly string[] = [FILE.sources, FILE.figures];

/** Disagreeing sources need at least two candidate values to be a disagreement. */
const MIN_CONFLICT_CANDIDATES = 2;

type Report = (file: string, path: string, message: string) => void;

// zod/mini ships without messages ("Invalid input"). A pack author needs to
// know what was expected, so pack files are parsed with the English messages.
const ENGLISH_MESSAGES = english().localeError;

interface CountryCatalog {
  loaded: ReadonlyMap<string, CountryPack>;
  attempted: ReadonlySet<string>;
}

function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>(
    (text, key) => (typeof key === 'number' ? `${text}[${key}]` : `${text}.${String(key)}`),
    '$',
  );
}

function lastSegment(directory: string): string {
  return directory.split('/').pop() ?? directory;
}

function checkFileNames(
  raw: RawPackDirectory,
  required: readonly string[],
  optional: readonly string[],
  report: Report,
): void {
  for (const name of required) {
    if (!raw.files.has(name)) report(`${raw.directory}/${name}`, '$', 'required file is missing');
  }
  for (const name of raw.files.keys()) {
    if (!required.includes(name) && !optional.includes(name)) {
      report(`${raw.directory}/${name}`, '$', 'unknown file; pack files are listed in docs/06');
    }
  }
}

function readFile<T>(
  raw: RawPackDirectory,
  name: string,
  schema: z.ZodMiniType<T>,
  report: Report,
): T | undefined {
  const file = `${raw.directory}/${name}`;
  const text = raw.files.get(name);
  if (text === undefined) return undefined;
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    report(file, '$', `not valid JSON: ${error instanceof Error ? error.message : 'unreadable'}`);
    return undefined;
  }
  const result = schema.safeParse(json, { error: ENGLISH_MESSAGES });
  if (result.success) return result.data;
  for (const issue of result.error.issues) report(file, formatPath(issue.path), issue.message);
  return undefined;
}

function checkUnique<T>(
  file: string,
  items: readonly T[],
  keyOf: (item: T) => string,
  report: Report,
): void {
  const seen = new Set<string>();
  items.forEach((item, index) => {
    const key = keyOf(item);
    if (seen.has(key)) report(file, `$[${index}]`, `duplicate "${key}"`);
    seen.add(key);
  });
}

function checkPrefix<T>(
  file: string,
  items: readonly T[],
  field: string,
  keyOf: (item: T) => string,
  prefix: string,
  report: Report,
): void {
  items.forEach((item, index) => {
    if (!keyOf(item).startsWith(prefix)) {
      report(file, `$[${index}].${field}`, `"${keyOf(item)}" must start with "${prefix}"`);
    }
  });
}

function checkSources(file: string, sources: readonly Source[], report: Report): void {
  checkUnique(file, sources, (source) => source.id, report);
  sources.forEach((source, index) => {
    const isPractice = source.type === 'practice';
    if (isPractice && source.urls.length > 0) {
      report(file, `$[${index}].urls`, 'a practice source has no URL');
    }
    if (!isPractice && source.urls.length === 0) {
      report(file, `$[${index}].urls`, `a ${source.type} source needs at least one URL`);
    }
  });
}

interface Evidence {
  source_ids: readonly string[];
  confidence: Confidence;
}

/** Every cited source must exist, and `[H]` means read from a primary source (research/README.md). */
function checkEvidence(
  file: string,
  entries: readonly Evidence[],
  sourceIndex: ReadonlyMap<string, Source>,
  report: Report,
): void {
  entries.forEach((entry, index) => {
    entry.source_ids.forEach((id, sourceIndexInEntry) => {
      if (!sourceIndex.has(id)) {
        report(file, `$[${index}].source_ids[${sourceIndexInEntry}]`, `unknown source "${id}"`);
      }
    });
    const hasPrimary = entry.source_ids.some((id) => sourceIndex.get(id)?.type === 'primary');
    if (entry.confidence === 'H' && !hasPrimary) {
      report(file, `$[${index}].confidence`, 'confidence H needs at least one primary source');
    }
  });
}

function checkFigures(file: string, figures: readonly Figure[], report: Report): void {
  figures.forEach((figure, index) => {
    const path = `$[${index}]`;
    if (figure.value !== null) {
      if (figure.candidates !== undefined) {
        report(file, `${path}.candidates`, 'candidates are only for figures whose value is null');
      }
      return;
    }
    if ((figure.candidates?.length ?? 0) < MIN_CONFLICT_CANDIDATES) {
      report(file, `${path}.candidates`, 'a figure without a value lists the conflicting values');
    }
    if (figure.confidence !== 'L') {
      report(file, `${path}.confidence`, 'conflicting sources mean confidence L');
    }
    if (figure.note_en === undefined) {
      report(file, `${path}.note_en`, 'a conflicting figure says how the sources disagree');
    }
  });
}

function checkManifest(
  file: string,
  manifest: CountryManifest | CorridorManifest,
  directoryName: string,
  report: Report,
): void {
  if (manifest.code !== directoryName) {
    report(file, '$.code', `code "${manifest.code}" does not match directory "${directoryName}"`);
  }
  if (manifest.status === 'released' && manifest.reviewed_by === null) {
    report(file, '$.reviewed_by', 'a released pack names the person who reviewed it');
  }
  if (manifest.status === 'released' && manifest.reviewed_on === null) {
    report(file, '$.reviewed_on', 'a released pack records when it was reviewed');
  }
}

function compileRules(
  file: string,
  rules: readonly RawChecklistRule[],
  documentTypeCodes: ReadonlySet<string>,
  report: Report,
): ChecklistRule[] {
  return rules.map((rule, index) => {
    if (!documentTypeCodes.has(rule.require.document_type)) {
      report(
        file,
        `$[${index}].require.document_type`,
        `unknown document type "${rule.require.document_type}"`,
      );
    }
    const when =
      rule.when === undefined
        ? undefined
        : compileCondition(rule.when, `$[${index}].when`, (path, message) => {
            report(file, path, message);
          });
    return { ...rule, when };
  });
}

function indexSources(sources: readonly Source[]): Map<string, Source> {
  return new Map(sources.map((source) => [source.id, source]));
}

function parseCountryPack(raw: RawPackDirectory, report: Report): CountryPack | undefined {
  checkFileNames(raw, COUNTRY_REQUIRED_FILES, COUNTRY_OPTIONAL_FILES, report);
  const manifest = readFile(raw, FILE.manifest, CountryManifestSchema, report);
  const sources = readFile(raw, FILE.sources, z.array(SourceSchema), report);
  const stages = readFile(raw, FILE.stages, z.array(StageSchema), report);
  const documentTypes = readFile(raw, FILE.documentTypes, z.array(DocumentTypeSchema), report);
  const rawRules = readFile(raw, FILE.checklistRules, z.array(RawChecklistRuleSchema), report);
  const figures = readFile(raw, FILE.figures, z.array(FigureSchema), report);
  const agentRules = readFile(raw, FILE.agentRules, z.array(BehaviourRuleSchema), report);
  const applicationRules = raw.files.has(FILE.applicationRules)
    ? readFile(raw, FILE.applicationRules, z.array(BehaviourRuleSchema), report)
    : [];
  const englishScores = raw.files.has(FILE.englishScores)
    ? readFile(raw, FILE.englishScores, z.array(EnglishScoreSchema), report)
    : [];
  if (
    !manifest ||
    !sources ||
    !stages ||
    !documentTypes ||
    !rawRules ||
    !figures ||
    !agentRules ||
    !applicationRules ||
    !englishScores
  ) {
    return undefined;
  }

  const file = (name: string): string => `${raw.directory}/${name}`;
  // The directory name is the pack's identity: a wrong manifest code is one issue, not a cascade.
  const code = lastSegment(raw.directory);
  const sourceIndex = indexSources(sources);
  checkManifest(file(FILE.manifest), manifest, lastSegment(raw.directory), report);
  checkSources(file(FILE.sources), sources, report);
  checkUnique(file(FILE.stages), stages, (stage) => `${stage.track}.${stage.code}`, report);
  checkUnique(file(FILE.documentTypes), documentTypes, (type) => type.code, report);
  checkPrefix(file(FILE.documentTypes), documentTypes, 'code', (t) => t.code, `${code}.`, report);
  checkUnique(file(FILE.checklistRules), rawRules, (rule) => rule.id, report);
  checkPrefix(file(FILE.checklistRules), rawRules, 'id', (rule) => rule.id, `${code}-`, report);
  checkEvidence(file(FILE.checklistRules), rawRules, sourceIndex, report);
  checkUnique(file(FILE.figures), figures, (figure) => figure.code, report);
  checkPrefix(file(FILE.figures), figures, 'code', (figure) => figure.code, `${code}.`, report);
  checkEvidence(file(FILE.figures), figures, sourceIndex, report);
  checkFigures(file(FILE.figures), figures, report);
  checkUnique(file(FILE.englishScores), englishScores, (score) => score.code, report);
  checkPrefix(
    file(FILE.englishScores),
    englishScores,
    'code',
    (score) => score.code,
    `${code}.`,
    report,
  );
  checkEvidence(file(FILE.englishScores), englishScores, sourceIndex, report);
  for (const [name, rules] of [
    [FILE.agentRules, agentRules],
    [FILE.applicationRules, applicationRules],
  ] as const) {
    checkUnique(file(name), rules, (rule) => rule.code, report);
    checkPrefix(file(name), rules, 'code', (rule) => rule.code, `${code}.`, report);
    checkEvidence(file(name), rules, sourceIndex, report);
  }
  const documentTypeCodes = new Set(documentTypes.map((type) => type.code));
  const checklistRules = compileRules(
    file(FILE.checklistRules),
    rawRules,
    documentTypeCodes,
    report,
  );
  return {
    manifest,
    sources,
    stages,
    documentTypes,
    checklistRules,
    figures,
    agentRules,
    applicationRules,
    englishScores,
  };
}

function corridorSourceIndex(
  file: string,
  packs: readonly { sources: readonly Source[] }[],
  report: Report,
): Map<string, Source> {
  const index = new Map<string, Source>();
  for (const source of packs.flatMap((pack) => pack.sources)) {
    if (index.has(source.id)) report(file, '$', `source "${source.id}" is defined twice`);
    index.set(source.id, source);
  }
  return index;
}

function findCountry(
  file: string,
  path: string,
  library: CountryCatalog,
  code: string,
  kind: CountryManifest['kind'],
  report: Report,
): CountryPack | undefined {
  const pack = library.loaded.get(code);
  if (pack?.manifest.kind === kind) return pack;
  // A pack that exists but failed has already reported why; saying it again here adds noise.
  if (!pack && library.attempted.has(code)) return undefined;
  report(file, path, `no ${kind} pack "${code}" loaded`);
  return undefined;
}

function parseCorridor(
  raw: RawPackDirectory,
  countries: CountryCatalog,
  report: Report,
): CorridorOverlay | undefined {
  checkFileNames(raw, CORRIDOR_REQUIRED_FILES, CORRIDOR_OPTIONAL_FILES, report);
  const manifest = readFile(raw, FILE.manifest, CorridorManifestSchema, report);
  const rawRules = readFile(raw, FILE.checklistRules, z.array(RawChecklistRuleSchema), report);
  const sources = raw.files.has(FILE.sources)
    ? readFile(raw, FILE.sources, z.array(SourceSchema), report)
    : [];
  const figures = raw.files.has(FILE.figures)
    ? readFile(raw, FILE.figures, z.array(FigureSchema), report)
    : [];
  if (!manifest || !rawRules || !sources || !figures) return undefined;

  const file = (name: string): string => `${raw.directory}/${name}`;
  const manifestFile = file(FILE.manifest);
  checkManifest(manifestFile, manifest, lastSegment(raw.directory), report);
  const expectedCode = `${manifest.source}-${manifest.destination}`;
  if (manifest.code !== expectedCode) {
    report(manifestFile, '$.code', `a corridor code is "source-destination": "${expectedCode}"`);
  }
  const source = findCountry(
    manifestFile,
    '$.source',
    countries,
    manifest.source,
    'source',
    report,
  );
  const destination = findCountry(
    manifestFile,
    '$.destination',
    countries,
    manifest.destination,
    'destination',
    report,
  );
  if (!source || !destination) return undefined;

  checkSources(file(FILE.sources), sources, report);
  const sourceIndex = corridorSourceIndex(
    file(FILE.sources),
    [source, destination, { sources }],
    report,
  );
  checkUnique(file(FILE.checklistRules), rawRules, (rule) => rule.id, report);
  const countryRuleIds = new Set(
    [...source.checklistRules, ...destination.checklistRules].map((rule) => rule.id),
  );
  rawRules.forEach((rule, index) => {
    if (countryRuleIds.has(rule.id)) {
      report(file(FILE.checklistRules), `$[${index}].id`, `"${rule.id}" is already a pack rule`);
    }
  });
  checkPrefix(file(FILE.checklistRules), rawRules, 'id', (r) => r.id, `${manifest.code}-`, report);
  checkEvidence(file(FILE.checklistRules), rawRules, sourceIndex, report);
  checkUnique(file(FILE.figures), figures, (figure) => figure.code, report);
  checkPrefix(file(FILE.figures), figures, 'code', (f) => f.code, `${manifest.code}.`, report);
  checkEvidence(file(FILE.figures), figures, sourceIndex, report);
  checkFigures(file(FILE.figures), figures, report);
  const documentTypeCodes = new Set(
    [...source.documentTypes, ...destination.documentTypes].map((type) => type.code),
  );
  const checklistRules = compileRules(
    file(FILE.checklistRules),
    rawRules,
    documentTypeCodes,
    report,
  );
  return { manifest, sources, checklistRules, figures };
}

/**
 * Parses and checks every pack and corridor overlay. It does not stop at the
 * first problem: the result lists every problem in every file, so one run
 * shows everything a pack author must fix.
 *
 * Checks: JSON syntax; each file's schema; required and unknown files; codes
 * match directories; every cited source exists; `[H]` cites a primary source;
 * every required document type exists; every rule condition uses known facts
 * and operators with values of the right type; conflicting figures carry
 * their candidates; released packs name their reviewer.
 *
 * @param input - Country pack directories and corridor overlay directories, as text
 * @returns The library, or every issue found
 */
export function parsePackLibrary(input: {
  countries: readonly RawPackDirectory[];
  corridors: readonly RawPackDirectory[];
}): PackLibraryResult {
  const issues: PackIssue[] = [];
  const report: Report = (file, path, message) => {
    issues.push({ file, path, message });
  };
  const countries = new Map<string, CountryPack>();
  for (const raw of input.countries) {
    const pack = parseCountryPack(raw, report);
    if (pack) countries.set(lastSegment(raw.directory), pack);
  }
  const catalog: CountryCatalog = {
    loaded: countries,
    attempted: new Set(input.countries.map((raw) => lastSegment(raw.directory))),
  };
  const corridors = new Map<string, CorridorOverlay>();
  for (const raw of input.corridors) {
    const overlay = parseCorridor(raw, catalog, report);
    if (overlay) corridors.set(lastSegment(raw.directory), overlay);
  }
  return issues.length > 0
    ? { ok: false, issues }
    : { ok: true, library: { countries, corridors } };
}
