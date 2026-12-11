import * as z from 'zod/mini';
import { RawConditionSchema } from './conditions';

/** Confidence tags from research/README.md. */
export const CONFIDENCE_TAGS = ['H', 'M', 'L'] as const;
export type Confidence = (typeof CONFIDENCE_TAGS)[number];

/** `practice` is unconfirmed industry practice recorded in our research; it has no URL. */
export const SOURCE_TYPES = ['primary', 'secondary', 'practice'] as const;

export const PACK_STATUSES = ['draft', 'released'] as const;
export const LANGUAGE_CODES = ['ne', 'en'] as const;
export const COUNT_UNITS = ['words', 'commencements', 'months', 'years', 'evidence_level'] as const;

const IsoDateSchema = z.iso.date();
const TextSchema = z.string().check(z.minLength(1));
const SourceIdsSchema = z.array(TextSchema).check(z.minLength(1));
const VersionSchema = z.string().check(z.regex(/^\d+\.\d+\.\d+$/));
const CountryCodeSchema = z.string().check(z.regex(/^[a-z]{2}$/));
const CurrencySchema = z.string().check(z.regex(/^[A-Z]{3}$/));

/** Fields every claim in a pack carries: where it came from, when it was read, how sure we are. */
const evidence = {
  source_ids: SourceIdsSchema,
  retrieved_on: IsoDateSchema,
  confidence: z.enum(CONFIDENCE_TAGS),
  note_en: z.optional(TextSchema),
};

const manifestCommon = {
  name_en: TextSchema,
  version: VersionSchema,
  status: z.enum(PACK_STATUSES),
  effective_from: z.nullable(IsoDateSchema),
  reviewed_by: z.nullable(TextSchema),
  reviewed_on: z.nullable(IsoDateSchema),
  next_review: IsoDateSchema,
  notes_en: z.optional(TextSchema),
};

export const CountryManifestSchema = z.strictObject({
  code: CountryCodeSchema,
  kind: z.enum(['source', 'destination']),
  currency: CurrencySchema,
  ...manifestCommon,
});

export const CorridorManifestSchema = z.strictObject({
  code: z.string().check(z.regex(/^[a-z]{2}-[a-z]{2}$/)),
  kind: z.literal('corridor'),
  source: CountryCodeSchema,
  destination: CountryCodeSchema,
  ...manifestCommon,
});

/** A source address is shown to staff as a link: https only, with no sign-in details in it. */
const SourceUrlSchema = z
  .url({ protocol: /^https$/ })
  .check(
    z.refine(
      (value) => !/^https:\/\/[^/?#]*@/i.test(value),
      'a source URL carries no user name or password',
    ),
  );

export const SourceSchema = z.strictObject({
  id: TextSchema,
  title_en: TextSchema,
  type: z.enum(SOURCE_TYPES),
  urls: z.array(SourceUrlSchema),
  retrieved_on: IsoDateSchema,
  access_note_en: z.optional(TextSchema),
});

export const StageSchema = z.strictObject({
  track: TextSchema,
  code: TextSchema,
  name_en: TextSchema,
  side_state: z.optional(z.boolean()),
});

export const DocumentTypeSchema = z.strictObject({
  code: TextSchema,
  name_en: TextSchema,
  issued_by_en: z.optional(TextSchema),
  languages: z.array(z.enum(LANGUAGE_CODES)),
  translation_required: z.boolean(),
  notes_en: z.optional(TextSchema),
});

export const RawChecklistRuleSchema = z.strictObject({
  id: TextSchema,
  when: z.optional(RawConditionSchema),
  require: z.strictObject({
    document_type: TextSchema,
    with_translation: z.optional(z.boolean()),
  }),
  reason_en: TextSchema,
  ...evidence,
});

const MoneySchema = z.strictObject({
  kind: z.literal('money'),
  amount_minor: z.int().check(z.nonnegative()),
  currency: CurrencySchema,
});

const CountValueSchema = z.strictObject({
  kind: z.literal('count'),
  count: z.int().check(z.nonnegative()),
  unit: z.enum(COUNT_UNITS),
});

const DateValueSchema = z.strictObject({
  kind: z.literal('date'),
  date: IsoDateSchema,
});

/** 100 % in basis points. */
const MAX_BASIS_POINTS = 10_000;

/** A rate such as a tax rate, in whole basis points: 1300 is 13 %. Never a float. */
const RateValueSchema = z.strictObject({
  kind: z.literal('rate'),
  basis_points: z.int().check(z.gte(0), z.lte(MAX_BASIS_POINTS)),
});

export const FigureValueSchema = z.discriminatedUnion('kind', [
  MoneySchema,
  CountValueSchema,
  DateValueSchema,
  RateValueSchema,
]);

/**
 * A figure. When sources disagree, `value` is null and `candidates` lists
 * every value found, so no code can use one of them by accident.
 */
export const FigureSchema = z.strictObject({
  code: TextSchema,
  label_en: TextSchema,
  value: z.nullable(FigureValueSchema),
  candidates: z.optional(z.array(FigureValueSchema)),
  per: z.optional(z.enum(['year', 'office'])),
  effective_from: z.optional(IsoDateSchema),
  ...evidence,
});

/** A rule that changes how the product behaves: a regulator duty, an agent rule, an application rule. */
export const BehaviourRuleSchema = z.strictObject({
  code: TextSchema,
  rule_en: TextSchema,
  behaviour_en: z.optional(TextSchema),
  cycle_en: z.optional(TextSchema),
  effective_from: z.optional(IsoDateSchema),
  ...evidence,
});

/** Published subclass 500 score bands. A null band means that test is excluded. */
export const EnglishScoreSchema = z.strictObject({
  code: TextSchema,
  name_en: TextSchema,
  test_from: z.nullable(IsoDateSchema),
  test_through: z.optional(IsoDateSchema),
  standard: TextSchema,
  elicos_10_or_pathway: z.nullable(TextSchema),
  elicos_20: z.nullable(TextSchema),
  ...evidence,
});

export type CountryManifest = z.infer<typeof CountryManifestSchema>;
export type CorridorManifest = z.infer<typeof CorridorManifestSchema>;
export type PackManifest = CountryManifest | CorridorManifest;
export type Source = z.infer<typeof SourceSchema>;
export type Stage = z.infer<typeof StageSchema>;
export type DocumentType = z.infer<typeof DocumentTypeSchema>;
export type RawChecklistRule = z.infer<typeof RawChecklistRuleSchema>;
export type FigureValue = z.infer<typeof FigureValueSchema>;
export type Figure = z.infer<typeof FigureSchema>;
export type BehaviourRule = z.infer<typeof BehaviourRuleSchema>;
export type EnglishScore = z.infer<typeof EnglishScoreSchema>;
