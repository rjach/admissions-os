import { describe, expect, it } from 'vitest';
import { type PackIssue, parsePackLibrary } from './library';
import {
  type SyntheticPackFiles,
  type SyntheticTree,
  syntheticTree,
  toDirectories,
} from './test/synthetic-packs';

type JsonObject = Record<string, unknown>;

function entries(packFiles: SyntheticPackFiles | undefined, name: string): JsonObject[] {
  const content = packFiles?.files[name];
  if (!Array.isArray(content)) throw new Error(`${name} is not a list in the synthetic tree`);
  return content;
}

function entry(packFiles: SyntheticPackFiles | undefined, name: string, index = 0): JsonObject {
  const item = entries(packFiles, name)[index];
  if (!item) throw new Error(`${name} has no entry ${index}`);
  return item;
}

function manifest(packFiles: SyntheticPackFiles | undefined): JsonObject {
  const content = packFiles?.files['pack.json'];
  if (!content || Array.isArray(content)) throw new Error('pack.json is not an object');
  return content;
}

function issuesFor(tree: SyntheticTree): PackIssue[] {
  const result = parsePackLibrary(toDirectories(tree));
  return result.ok ? [] : result.issues;
}

const CORRIDOR = 'xs-xd';

describe('parsePackLibrary', () => {
  it('accepts the synthetic tree', () => {
    const result = parsePackLibrary(toDirectories(syntheticTree()));
    expect(result.ok).toBe(true);
    expect(result.ok && [...result.library.corridors.keys()]).toEqual([CORRIDOR]);
  });

  it.each<[string, (tree: SyntheticTree) => void, PackIssue]>([
    [
      'a missing required file',
      (tree) => tree.countries.xd?.omit.push('figures.json'),
      { file: 'xd/figures.json', path: '$', message: 'required file is missing' },
    ],
    [
      'an unknown file',
      (tree) => {
        if (tree.countries.xd) tree.countries.xd.rawText['figure.json'] = '[]';
      },
      {
        file: 'xd/figure.json',
        path: '$',
        message: 'unknown file; pack files are listed in docs/06',
      },
    ],
    [
      'a figure without a retrieved date',
      (tree) => {
        delete entry(tree.countries.xd, 'figures.json').retrieved_on;
      },
      {
        file: 'xd/figures.json',
        path: '$[0].retrieved_on',
        message: 'Invalid input: expected string, received undefined',
      },
    ],
    [
      'a figure without a confidence tag',
      (tree) => {
        delete entry(tree.countries.xd, 'figures.json').confidence;
      },
      {
        file: 'xd/figures.json',
        path: '$[0].confidence',
        message: 'Invalid option: expected one of "H"|"M"|"L"',
      },
    ],
    [
      'a figure without a source',
      (tree) => {
        entry(tree.countries.xd, 'figures.json').source_ids = [];
      },
      {
        file: 'xd/figures.json',
        path: '$[0].source_ids',
        message: 'Too small: expected array to have >=1 items',
      },
    ],
    [
      'a figure citing a source the pack does not have',
      (tree) => {
        entry(tree.countries.xd, 'figures.json').source_ids = ['XD9'];
      },
      { file: 'xd/figures.json', path: '$[0].source_ids[0]', message: 'unknown source "XD9"' },
    ],
    [
      'a rule citing a source the pack does not have',
      (tree) => {
        entry(tree.countries.xd, 'checklist-rules.json').source_ids = ['XS1'];
      },
      {
        file: 'xd/checklist-rules.json',
        path: '$[0].source_ids[0]',
        message: 'unknown source "XS1"',
      },
    ],
    [
      'an agent rule citing a source the pack does not have',
      (tree) => {
        entry(tree.countries.xd, 'agent-rules.json').source_ids = ['XD2'];
      },
      { file: 'xd/agent-rules.json', path: '$[0].source_ids[0]', message: 'unknown source "XD2"' },
    ],
    [
      'a rule requiring a document type the pack does not have',
      (tree) => {
        entry(tree.countries.xd, 'checklist-rules.json').require = { document_type: 'xd.passport' };
      },
      {
        file: 'xd/checklist-rules.json',
        path: '$[0].require.document_type',
        message: 'unknown document type "xd.passport"',
      },
    ],
    [
      'a corridor rule citing a source in neither pack',
      (tree) => {
        entry(tree.corridors[CORRIDOR], 'checklist-rules.json').source_ids = ['ZZ1'];
      },
      {
        file: 'corridors/xs-xd/checklist-rules.json',
        path: '$[0].source_ids[0]',
        message: 'unknown source "ZZ1"',
      },
    ],
    [
      'a corridor rule requiring a document type in neither pack',
      (tree) => {
        entry(tree.corridors[CORRIDOR], 'checklist-rules.json').require = {
          document_type: 'xs.mortgage',
        };
      },
      {
        file: 'corridors/xs-xd/checklist-rules.json',
        path: '$[0].require.document_type',
        message: 'unknown document type "xs.mortgage"',
      },
    ],
    [
      'a condition on an unknown fact',
      (tree) => {
        entry(tree.corridors[CORRIDOR], 'checklist-rules.json').when = {
          fact: 'funding.source',
          op: '==',
          value: 'loan',
        };
      },
      {
        file: 'corridors/xs-xd/checklist-rules.json',
        path: '$[0].when.fact',
        message: 'unknown fact "funding.source"',
      },
    ],
    [
      'a condition with an unknown operator',
      (tree) => {
        entry(tree.corridors[CORRIDOR], 'checklist-rules.json').when = {
          fact: 'funding.route',
          op: 'is',
          value: 'loan',
        };
      },
      {
        file: 'corridors/xs-xd/checklist-rules.json',
        path: '$[0].when.op',
        message: 'unknown operator "is"',
      },
    ],
    [
      'confidence H without a primary source',
      (tree) => {
        entry(tree.countries.xd, 'checklist-rules.json').confidence = 'H';
      },
      {
        file: 'xd/checklist-rules.json',
        path: '$[0].confidence',
        message: 'confidence H needs at least one primary source',
      },
    ],
    [
      'two rules with one id',
      (tree) => {
        entries(tree.countries.xd, 'checklist-rules.json').push({
          ...entry(tree.countries.xd, 'checklist-rules.json'),
        });
      },
      { file: 'xd/checklist-rules.json', path: '$[1]', message: 'duplicate "xd-insurance"' },
    ],
    [
      'a document type named outside its pack',
      (tree) => {
        entries(tree.countries.xd, 'document-types.json').push({
          code: 'xs.insurance',
          name_en: 'Misplaced',
          languages: [],
          translation_required: false,
        });
      },
      {
        file: 'xd/document-types.json',
        path: '$[1].code',
        message: '"xs.insurance" must start with "xd."',
      },
    ],
    [
      'a pack code that differs from its directory',
      (tree) => {
        manifest(tree.countries.xd).code = 'xz';
      },
      { file: 'xd/pack.json', path: '$.code', message: 'code "xz" does not match directory "xd"' },
    ],
    [
      'a released pack with no reviewer',
      (tree) => {
        Object.assign(manifest(tree.countries.xd), {
          status: 'released',
          reviewed_on: '2026-12-02',
        });
      },
      {
        file: 'xd/pack.json',
        path: '$.reviewed_by',
        message: 'a released pack names the person who reviewed it',
      },
    ],
    [
      'a conflicting figure with one candidate',
      (tree) => {
        Object.assign(entry(tree.countries.xd, 'figures.json'), {
          value: null,
          candidates: [{ kind: 'money', amount_minor: 1, currency: 'XXX' }],
          confidence: 'L',
          note_en: 'Synthetic sources disagree.',
        });
      },
      {
        file: 'xd/figures.json',
        path: '$[0].candidates',
        message: 'a figure without a value lists the conflicting values',
      },
    ],
    [
      'a practice source with a URL',
      (tree) => {
        entry(tree.corridors[CORRIDOR], 'sources.json').urls = ['https://example.invalid/p'];
      },
      {
        file: 'corridors/xs-xd/sources.json',
        path: '$[0].urls',
        message: 'a practice source has no URL',
      },
    ],
    [
      'a corridor whose destination pack is not loaded',
      (tree) => {
        const overlay = tree.corridors[CORRIDOR];
        if (!overlay) throw new Error('synthetic corridor missing');
        Object.assign(manifest(overlay), { destination: 'xq', code: 'xs-xq' });
        tree.corridors = { 'xs-xq': overlay };
      },
      {
        file: 'corridors/xs-xq/pack.json',
        path: '$.destination',
        message: 'no destination pack "xq" loaded',
      },
    ],
    [
      'a source defined in two packs of one corridor',
      (tree) => {
        entries(tree.corridors[CORRIDOR], 'sources.json').push({
          ...entry(tree.countries.xs, 'sources.json'),
        });
      },
      {
        file: 'corridors/xs-xd/sources.json',
        path: '$',
        message: 'source "XS1" is defined twice',
      },
    ],
  ])('reports %s with its file and path', (_name, change, issue) => {
    const tree = syntheticTree();
    change(tree);
    expect(issuesFor(tree)).toEqual([issue]);
  });

  it('reports broken JSON with the file name', () => {
    const tree = syntheticTree();
    if (tree.countries.xs) tree.countries.xs.rawText['stages.json'] = '[{"track": }';
    const issues = issuesFor(tree);
    expect(issues.map(({ file, path }) => ({ file, path }))).toEqual([
      { file: 'xs/stages.json', path: '$' },
    ]);
    expect(issues[0]?.message).toMatch(/^not valid JSON: /);
  });

  it('reports every problem in one run', () => {
    const tree = syntheticTree();
    entry(tree.countries.xd, 'figures.json').source_ids = ['XD9'];
    entry(tree.corridors[CORRIDOR], 'checklist-rules.json').when = {
      fact: 'x',
      op: '==',
      value: 1,
    };
    expect(issuesFor(tree).map((issue) => `${issue.file} ${issue.path}`)).toEqual([
      'xd/figures.json $[0].source_ids[0]',
      'corridors/xs-xd/checklist-rules.json $[0].when.fact',
    ]);
  });
});
