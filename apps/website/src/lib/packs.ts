import { z } from 'zod';
import auApplicationRules from '../../../../packs/au/application-rules.json';
import auFigures from '../../../../packs/au/figures.json';
import auManifest from '../../../../packs/au/pack.json';
import auSources from '../../../../packs/au/sources.json';
import npAgentRules from '../../../../packs/np/agent-rules.json';
import npFigures from '../../../../packs/np/figures.json';
import npManifest from '../../../../packs/np/pack.json';
import npSources from '../../../../packs/np/sources.json';

/*
 * The website reads the country packs at build time and never states a figure of its own.
 * The schemas are the website's own reading of the pack files: the site is independent of
 * @aos/shared (founder, 6 December 2026). A pack that does not parse fails the build.
 */

const confidenceSchema = z.enum(['H', 'M', 'L']);
export type Confidence = z.infer<typeof confidenceSchema>;

const moneySchema = z.object({
  kind: z.literal('money'),
  amount_minor: z.number().int(),
  currency: z.string().length(3),
});
const countSchema = z.object({ kind: z.literal('count'), count: z.number(), unit: z.string() });
const dateSchema = z.object({ kind: z.literal('date'), date: z.iso.date() });
const rateSchema = z.object({ kind: z.literal('rate'), basis_points: z.number().int() });
const valueSchema = z.discriminatedUnion('kind', [
  moneySchema,
  countSchema,
  dateSchema,
  rateSchema,
]);
export type PackValue = z.infer<typeof valueSchema>;
export type PackMoney = z.infer<typeof moneySchema>;

const figureSchema = z.object({
  code: z.string(),
  label_en: z.string(),
  value: valueSchema.nullable(),
  candidates: z.array(valueSchema).optional(),
  per: z.string().optional(),
  effective_from: z.iso.date().optional(),
  source_ids: z.array(z.string()).min(1),
  retrieved_on: z.iso.date(),
  confidence: confidenceSchema,
  note_en: z.string().optional(),
});

const ruleSchema = z.object({
  code: z.string(),
  rule_en: z.string(),
  behaviour_en: z.string().optional(),
  cycle_en: z.string().optional(),
  effective_from: z.iso.date().optional(),
  source_ids: z.array(z.string()).min(1),
  retrieved_on: z.iso.date(),
  confidence: confidenceSchema,
  note_en: z.string().optional(),
});

const sourceSchema = z.object({
  id: z.string(),
  title_en: z.string(),
  type: z.enum(['primary', 'secondary', 'practice']),
  urls: z.array(z.url()),
  retrieved_on: z.iso.date(),
  access_note_en: z.string().optional(),
});
export type PackSource = z.infer<typeof sourceSchema>;

const manifestSchema = z.object({
  code: z.string(),
  name_en: z.string(),
  version: z.string(),
  status: z.enum(['draft', 'released']),
  reviewed_on: z.iso.date().nullable(),
  next_review: z.iso.date(),
});
export type PackManifest = z.infer<typeof manifestSchema>;

export type PackFigure = z.infer<typeof figureSchema> & { sources: PackSource[] };
export type PackRule = z.infer<typeof ruleSchema> & { sources: PackSource[] };

interface Pack {
  manifest: PackManifest;
  figures: Map<string, PackFigure>;
  rules: Map<string, PackRule>;
}

function withSources<T extends { code: string; source_ids: string[] }>(
  entry: T,
  sources: Map<string, PackSource>,
): T & { sources: PackSource[] } {
  const resolved = entry.source_ids.map((id) => {
    const source = sources.get(id);
    if (!source) throw new Error(`Pack entry ${entry.code} cites unknown source ${id}`);
    return source;
  });
  return { ...entry, sources: resolved };
}

function loadPack(files: {
  manifest: unknown;
  figures: unknown;
  rules: unknown;
  sources: unknown;
}): Pack {
  const sources = new Map(
    z
      .array(sourceSchema)
      .parse(files.sources)
      .map((s) => [s.id, s]),
  );
  const figures = z.array(figureSchema).parse(files.figures);
  const rules = z.array(ruleSchema).parse(files.rules);
  return {
    manifest: manifestSchema.parse(files.manifest),
    figures: new Map(figures.map((f) => [f.code, withSources(f, sources)])),
    rules: new Map(rules.map((r) => [r.code, withSources(r, sources)])),
  };
}

const packs = {
  au: loadPack({
    manifest: auManifest,
    figures: auFigures,
    rules: auApplicationRules,
    sources: auSources,
  }),
  np: loadPack({
    manifest: npManifest,
    figures: npFigures,
    rules: npAgentRules,
    sources: npSources,
  }),
};

export type PackCode = keyof typeof packs;

/** @returns the pack's manifest (version, status, review date) */
export function packManifest(pack: PackCode): PackManifest {
  return packs[pack].manifest;
}

/**
 * @param pack - the country pack
 * @param code - the figure code, for example `au.living.student`
 * @returns the figure with its sources resolved
 * @throws when the pack has no such figure, so a renamed figure fails the build
 */
export function packFigure(pack: PackCode, code: string): PackFigure {
  const figure = packs[pack].figures.get(code);
  if (!figure) throw new Error(`Pack ${pack} has no figure ${code}`);
  return figure;
}

/**
 * @returns the figure's money value
 * @throws when the figure is not a settled money value (sources disagree, or it is not money)
 */
export function packMoney(pack: PackCode, code: string): PackMoney {
  const { value } = packFigure(pack, code);
  if (value?.kind !== 'money') throw new Error(`Figure ${code} is not a settled money value`);
  return value;
}

/** @returns the figure's count value, or throws when it is not a settled count */
export function packCount(pack: PackCode, code: string): number {
  const { value } = packFigure(pack, code);
  if (value?.kind !== 'count') throw new Error(`Figure ${code} is not a settled count`);
  return value.count;
}

/**
 * @returns the rule with its sources resolved
 * @throws when the pack has no such rule
 */
export function packRule(pack: PackCode, code: string): PackRule {
  const rule = packs[pack].rules.get(code);
  if (!rule) throw new Error(`Pack ${pack} has no rule ${code}`);
  return rule;
}

/** @returns every rule in the pack, in file order */
export function packRules(pack: PackCode): PackRule[] {
  return [...packs[pack].rules.values()];
}

/**
 * @param today - an ISO date (YYYY-MM-DD)
 * @returns true when the pack is past its review date and must not be presented as current
 */
export function isPastReview(manifest: PackManifest, today: string): boolean {
  return today > manifest.next_review;
}

/**
 * @param ids - source IDs from the pack's sources.json
 * @returns the sources, for a fact the page states outside a figure or rule
 * @throws when an ID is unknown
 */
export function packSources(pack: PackCode, ids: string[]): PackSource[] {
  const all = packSourceIndex[pack];
  return ids.map((id) => {
    const source = all.get(id);
    if (!source) throw new Error(`Pack ${pack} has no source ${id}`);
    return source;
  });
}

const packSourceIndex: Record<PackCode, Map<string, PackSource>> = {
  au: new Map(
    z
      .array(sourceSchema)
      .parse(auSources)
      .map((s) => [s.id, s]),
  ),
  np: new Map(
    z
      .array(sourceSchema)
      .parse(npSources)
      .map((s) => [s.id, s]),
  ),
};
