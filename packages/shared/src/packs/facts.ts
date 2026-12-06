import * as z from 'zod/mini';

/**
 * The student facts a checklist rule may test. The list comes from
 * docs/03-workflows.md (step 4) and docs/06-country-packs.md (rule 6). A rule
 * that names a fact outside this list fails when the packs load.
 *
 * Source and destination country are not facts: the corridor already fixes them.
 */

export const FUNDING_ROUTES = ['loan', 'savings', 'mixed'] as const;
export const INCOME_SOURCES = ['salary', 'business', 'rental', 'pension', 'agriculture'] as const;
export const MARITAL_STATUSES = ['single', 'married'] as const;
export const PROVIDER_TYPES = ['university', 'tafe', 'school', 'private_college'] as const;

const CountSchema = z.int().check(z.nonnegative());

/** One student's facts. Every fact is optional: a missing fact makes a rule undetermined. */
export const StudentFactsSchema = z.strictObject({
  'funding.route': z.optional(z.enum(FUNDING_ROUTES)),
  'sponsors.count': z.optional(CountSchema),
  'sponsors.income_sources': z.optional(z.array(z.enum(INCOME_SOURCES))),
  marital_status: z.optional(z.enum(MARITAL_STATUSES)),
  'dependants.count': z.optional(CountSchema),
  'age.years': z.optional(CountSchema),
  'study_gap.months': z.optional(CountSchema),
  'employment.has_history': z.optional(z.boolean()),
  'visa_history.prior_refusal': z.optional(z.boolean()),
  'provider.type': z.optional(z.enum(PROVIDER_TYPES)),
  'education.bachelor_completed': z.optional(z.boolean()),
  'education.foreign_or_non_neb_qualification': z.optional(z.boolean()),
  'offer.received': z.optional(z.boolean()),
});

export type StudentFacts = z.infer<typeof StudentFactsSchema>;
export type FactName = keyof StudentFacts;

export type FactDefinition =
  | { kind: 'enum'; values: readonly string[] }
  | { kind: 'enum_list'; values: readonly string[] }
  | { kind: 'count' }
  | { kind: 'boolean' };

/** How each fact may be compared. The Record type makes the compiler reject a missing fact. */
export const FACTS: Readonly<Record<FactName, FactDefinition>> = {
  'funding.route': { kind: 'enum', values: FUNDING_ROUTES },
  'sponsors.count': { kind: 'count' },
  'sponsors.income_sources': { kind: 'enum_list', values: INCOME_SOURCES },
  marital_status: { kind: 'enum', values: MARITAL_STATUSES },
  'dependants.count': { kind: 'count' },
  'age.years': { kind: 'count' },
  'study_gap.months': { kind: 'count' },
  'employment.has_history': { kind: 'boolean' },
  'visa_history.prior_refusal': { kind: 'boolean' },
  'provider.type': { kind: 'enum', values: PROVIDER_TYPES },
  'education.bachelor_completed': { kind: 'boolean' },
  'education.foreign_or_non_neb_qualification': { kind: 'boolean' },
  'offer.received': { kind: 'boolean' },
};

/**
 * Whether a name read from a pack file is a known fact.
 *
 * @param name - The fact name as written in a rule
 * @returns true when the name is in the fact registry
 */
export function isFactName(name: string): name is FactName {
  return Object.hasOwn(FACTS, name);
}
