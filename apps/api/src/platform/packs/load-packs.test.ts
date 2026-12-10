import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type Corridor,
  StudentFactsSchema,
  buildChecklist,
  packReviewStatus,
  resolveCorridor,
} from '@aos/shared/packs';
import { afterEach, describe, expect, it } from 'vitest';
import { NP_AU_STUDENTS } from '../../test/synthetic/np-au-students';
import { PackLoadError, loadPackLibrary } from './load-packs';

const REPOSITORY_PACKS = fileURLToPath(new URL('../../../../../packs', import.meta.url));

async function npAuCorridor(): Promise<Corridor> {
  const result = resolveCorridor(await loadPackLibrary(REPOSITORY_PACKS), 'np', 'au');
  if (!result.ok) throw new Error('np-au corridor did not resolve');
  return result.corridor;
}

describe('loadPackLibrary on the repository packs', () => {
  it('loads np, au and the np-au corridor without a validation problem', async () => {
    const library = await loadPackLibrary(REPOSITORY_PACKS);
    expect([...library.countries.keys()]).toEqual(['au', 'np']);
    expect([...library.corridors.keys()]).toEqual(['np-au']);
  });

  it('reports the draft packs and their review dates', async () => {
    expect(packReviewStatus((await npAuCorridor()).manifests, '2026-12-06')).toEqual([
      {
        code: 'np',
        version: '0.2.0',
        status: 'draft',
        nextReview: '2027-03-05',
        isPastReview: false,
      },
      {
        code: 'au',
        version: '0.1.0',
        status: 'draft',
        nextReview: '2027-01-04',
        isPastReview: false,
      },
      {
        code: 'np-au',
        version: '0.1.0',
        status: 'draft',
        nextReview: '2027-01-04',
        isPastReview: false,
      },
    ]);
  });

  it('marks the destination pack past review after its 30-day cycle', async () => {
    const statuses = packReviewStatus((await npAuCorridor()).manifests, '2027-01-05');
    expect(statuses.map(({ code, isPastReview }) => ({ code, isPastReview }))).toEqual([
      { code: 'np', isPastReview: false },
      { code: 'au', isPastReview: true },
      { code: 'np-au', isPastReview: true },
    ]);
  });
});

describe('np-au checklists for synthetic students', () => {
  it.each(NP_AU_STUDENTS)('builds the expected checklist for $description', async (student) => {
    const checklist = buildChecklist(await npAuCorridor(), StudentFactsSchema.parse(student.facts));
    expect(checklist.packVersions).toEqual([
      { code: 'np', version: '0.2.0', status: 'draft' },
      { code: 'au', version: '0.1.0', status: 'draft' },
      { code: 'np-au', version: '0.1.0', status: 'draft' },
    ]);
    expect(
      checklist.items.map((item) => ({
        documentType: item.documentType,
        withTranslation: item.withTranslation,
        ruleIds: item.reasons.map((reason) => reason.ruleId),
      })),
    ).toEqual(student.expectedItems);
    expect(
      checklist.undetermined.map(({ ruleId, missingFacts }) => ({ ruleId, missingFacts })),
    ).toEqual(student.expectedUndetermined);
  });

  it('carries the source and confidence of each reason into the checklist', async () => {
    const checklist = buildChecklist(await npAuCorridor(), NP_AU_STUDENTS[0]?.facts ?? {});
    expect(checklist.items.find((item) => item.documentType === 'au.oshc_policy')).toEqual({
      documentType: 'au.oshc_policy',
      nameEn: 'Overseas Student Health Cover (OSHC) policy',
      withTranslation: false,
      reasons: [
        {
          ruleId: 'au-oshc',
          packCode: 'au',
          reasonEn:
            'Overseas Student Health Cover is required for the visa period unless an exemption applies.',
          sourceIds: ['A7'],
          retrievedOn: '2026-12-05',
          confidence: 'H',
        },
      ],
    });
  });
});

describe('loadPackLibrary on a broken copy', () => {
  let workDirectory: string | undefined;

  afterEach(async () => {
    if (workDirectory) await rm(workDirectory, { recursive: true, force: true });
  });

  async function copyOfPacks(): Promise<string> {
    workDirectory = await mkdtemp(join(tmpdir(), 'aos-packs-'));
    const packsRoot = join(workDirectory, 'packs');
    await cp(REPOSITORY_PACKS, packsRoot, { recursive: true });
    return packsRoot;
  }

  it('fails with every problem named by file and JSON path', async () => {
    const packsRoot = await copyOfPacks();
    const figuresPath = join(packsRoot, 'au', 'figures.json');
    const figures = (await readFile(figuresPath, 'utf8')).replace(
      '"confidence": "M"',
      '"confidence": "high"',
    );
    await writeFile(figuresPath, figures);
    await writeFile(join(packsRoot, 'np', 'stages.json'), '[');

    const failure = await loadPackLibrary(packsRoot).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(PackLoadError);
    const issues = failure instanceof PackLoadError ? failure.issues : [];
    expect(issues.map(({ file, path }) => `${file} ${path}`)).toEqual([
      'au/figures.json $[0].confidence',
      'np/stages.json $',
    ]);
    expect(failure instanceof Error && failure.message).toContain(
      'Country packs failed validation (2 problems):\n  au/figures.json $[0].confidence: ',
    );
  });

  it('fails when a corridor rule requires a document type neither pack defines', async () => {
    const packsRoot = await copyOfPacks();
    const rulesPath = join(packsRoot, 'corridors', 'np-au', 'checklist-rules.json');
    const rules = (await readFile(rulesPath, 'utf8')).replace(
      '"document_type": "np.passport"',
      '"document_type": "np.visa_grant"',
    );
    await writeFile(rulesPath, rules);

    await expect(loadPackLibrary(packsRoot)).rejects.toMatchObject({
      issues: [
        {
          file: 'corridors/np-au/checklist-rules.json',
          path: '$[0].require.document_type',
          message: 'unknown document type "np.visa_grant"',
        },
      ],
    });
  });
});
