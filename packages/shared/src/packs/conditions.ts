import * as z from 'zod/mini';
import { FACTS, type FactDefinition, type FactName, type StudentFacts, isFactName } from './facts';

const EQUALITY_OPERATORS = ['==', '!='] as const;
const MEMBERSHIP_OPERATORS = ['in', 'not in'] as const;
const ORDER_OPERATORS = ['<', '<=', '>', '>='] as const;
const LIST_OPERATORS = ['contains'] as const;
const PRESENCE_OPERATORS = ['exists'] as const;

export const OPERATORS = [
  ...EQUALITY_OPERATORS,
  ...MEMBERSHIP_OPERATORS,
  ...ORDER_OPERATORS,
  ...LIST_OPERATORS,
  ...PRESENCE_OPERATORS,
] as const;

export type Operator = (typeof OPERATORS)[number];

const OPERATORS_BY_KIND: Record<FactDefinition['kind'], readonly Operator[]> = {
  enum: [...EQUALITY_OPERATORS, ...MEMBERSHIP_OPERATORS, ...PRESENCE_OPERATORS],
  enum_list: [...LIST_OPERATORS, ...PRESENCE_OPERATORS],
  count: [
    ...EQUALITY_OPERATORS,
    ...MEMBERSHIP_OPERATORS,
    ...ORDER_OPERATORS,
    ...PRESENCE_OPERATORS,
  ],
  boolean: [...EQUALITY_OPERATORS, ...PRESENCE_OPERATORS],
};

type Scalar = string | number | boolean;

/** A condition as written in a pack file, before facts and operators are checked. */
export type RawCondition =
  | { all: RawCondition[] }
  | { any: RawCondition[] }
  | { not: RawCondition }
  | { fact: string; op: string; value?: Scalar | Scalar[] | undefined };

const ScalarSchema = z.union([z.string(), z.number(), z.boolean()]);

export const RawConditionSchema: z.ZodMiniType<RawCondition> = z.union([
  z.strictObject({ all: z.array(z.lazy(() => RawConditionSchema)) }),
  z.strictObject({ any: z.array(z.lazy(() => RawConditionSchema)) }),
  z.strictObject({ not: z.lazy(() => RawConditionSchema) }),
  z.strictObject({
    fact: z.string(),
    op: z.string(),
    value: z.optional(z.union([ScalarSchema, z.array(ScalarSchema)])),
  }),
]);

export type Comparison =
  | { fact: FactName; op: (typeof EQUALITY_OPERATORS)[number]; value: Scalar }
  | { fact: FactName; op: (typeof MEMBERSHIP_OPERATORS)[number]; value: readonly Scalar[] }
  | { fact: FactName; op: (typeof ORDER_OPERATORS)[number]; value: number }
  | { fact: FactName; op: 'contains'; value: string }
  | { fact: FactName; op: 'exists' };

/** A condition whose facts, operators and values have been checked against the fact registry. */
export type Condition =
  { all: readonly Condition[] } | { any: readonly Condition[] } | { not: Condition } | Comparison;

/** Receives one problem found in a condition, at a path inside the pack file. */
export type ReportIssue = (path: string, message: string) => void;

function isOperator(op: string): op is Operator {
  return (OPERATORS as readonly string[]).includes(op);
}

function fitsFact(definition: FactDefinition, value: Scalar): boolean {
  switch (definition.kind) {
    case 'enum':
    case 'enum_list':
      return typeof value === 'string' && definition.values.includes(value);
    case 'count':
      return Number.isInteger(value) && typeof value === 'number' && value >= 0;
    case 'boolean':
      return typeof value === 'boolean';
  }
}

function describeValue(value: Scalar | Scalar[] | undefined): string {
  return value === undefined ? 'nothing' : JSON.stringify(value);
}

function buildComparison(
  fact: FactName,
  op: Operator,
  value: Scalar | Scalar[] | undefined,
): Comparison | undefined {
  const definition = FACTS[fact];
  switch (op) {
    case 'exists':
      return value === undefined ? { fact, op } : undefined;
    case '==':
    case '!=':
      return value !== undefined && !Array.isArray(value) && fitsFact(definition, value)
        ? { fact, op, value }
        : undefined;
    case 'in':
    case 'not in':
      return Array.isArray(value) &&
        value.length > 0 &&
        value.every((item) => fitsFact(definition, item))
        ? { fact, op, value }
        : undefined;
    case '<':
    case '<=':
    case '>':
    case '>=':
      return typeof value === 'number' && fitsFact(definition, value)
        ? { fact, op, value }
        : undefined;
    case 'contains':
      return typeof value === 'string' && fitsFact(definition, value)
        ? { fact, op, value }
        : undefined;
  }
}

function compileComparison(
  raw: { fact: string; op: string; value?: Scalar | Scalar[] | undefined },
  path: string,
  report: ReportIssue,
): Comparison | undefined {
  if (!isFactName(raw.fact)) {
    report(`${path}.fact`, `unknown fact "${raw.fact}"`);
    return undefined;
  }
  if (!isOperator(raw.op)) {
    report(`${path}.op`, `unknown operator "${raw.op}"`);
    return undefined;
  }
  const kind = FACTS[raw.fact].kind;
  if (!OPERATORS_BY_KIND[kind].includes(raw.op)) {
    report(`${path}.op`, `operator "${raw.op}" does not apply to fact "${raw.fact}" (${kind})`);
    return undefined;
  }
  const comparison = buildComparison(raw.fact, raw.op, raw.value);
  if (comparison === undefined) {
    report(
      `${path}.value`,
      `value ${describeValue(raw.value)} does not fit operator "${raw.op}" on fact "${raw.fact}"`,
    );
  }
  return comparison;
}

/**
 * Checks a condition read from a pack against the fact registry and returns
 * its typed form. Every problem is reported with its path; nothing is thrown,
 * so one load reports every problem in every file.
 *
 * @param raw - The condition as parsed from JSON
 * @param path - Where the condition sits in its file, for issue messages
 * @param report - Receives each problem found
 * @returns The checked condition, or undefined when any part of it is invalid
 */
export function compileCondition(
  raw: RawCondition,
  path: string,
  report: ReportIssue,
): Condition | undefined {
  if ('all' in raw || 'any' in raw) {
    const combinator = 'all' in raw ? 'all' : 'any';
    const children = 'all' in raw ? raw.all : raw.any;
    const compiled = children.map((child, index) =>
      compileCondition(child, `${path}.${combinator}[${index}]`, report),
    );
    if (!compiled.every((child) => child !== undefined)) return undefined;
    return combinator === 'all' ? { all: compiled } : { any: compiled };
  }
  if ('not' in raw) {
    const inner = compileCondition(raw.not, `${path}.not`, report);
    return inner === undefined ? undefined : { not: inner };
  }
  return compileComparison(raw, path, report);
}

/** Three-valued result: a rule over a missing fact is neither met nor unmet. */
export type Truth = 'true' | 'false' | 'unknown';

function truthOf(value: boolean): Truth {
  return value ? 'true' : 'false';
}

function assertNever(value: never): never {
  throw new Error(`Unhandled condition: ${JSON.stringify(value)}`);
}

function compare(comparison: Comparison, facts: StudentFacts): Truth {
  const actual = facts[comparison.fact];
  if (comparison.op === 'exists') return truthOf(actual !== undefined);
  if (actual === undefined) return 'unknown';

  // Pack loading has already matched each operator to its fact kind, so a
  // mismatch here is a bug in the registry, not bad data.
  const mismatch = (): never => {
    throw new Error(`Operator "${comparison.op}" cannot compare fact "${comparison.fact}"`);
  };

  switch (comparison.op) {
    case '==':
      return truthOf(actual === comparison.value);
    case '!=':
      return truthOf(actual !== comparison.value);
    case 'in':
    case 'not in': {
      if (Array.isArray(actual)) return mismatch();
      const found = comparison.value.includes(actual);
      return truthOf(comparison.op === 'in' ? found : !found);
    }
    case '<':
      return typeof actual === 'number' ? truthOf(actual < comparison.value) : mismatch();
    case '<=':
      return typeof actual === 'number' ? truthOf(actual <= comparison.value) : mismatch();
    case '>':
      return typeof actual === 'number' ? truthOf(actual > comparison.value) : mismatch();
    case '>=':
      return typeof actual === 'number' ? truthOf(actual >= comparison.value) : mismatch();
    case 'contains':
      return Array.isArray(actual)
        ? truthOf(actual.some((item) => item === comparison.value))
        : mismatch();
    default:
      return assertNever(comparison);
  }
}

/**
 * Evaluates a condition with Kleene logic: `all` is false if any part is
 * false, `any` is true if any part is true, and a comparison on a missing
 * fact is unknown. `exists` is never unknown.
 *
 * @param condition - A checked condition
 * @param facts - The student's facts
 * @returns 'true', 'false' or 'unknown'
 */
export function evaluateCondition(condition: Condition, facts: StudentFacts): Truth {
  if ('all' in condition) {
    const results = condition.all.map((child) => evaluateCondition(child, facts));
    if (results.includes('false')) return 'false';
    return results.includes('unknown') ? 'unknown' : 'true';
  }
  if ('any' in condition) {
    const results = condition.any.map((child) => evaluateCondition(child, facts));
    if (results.includes('true')) return 'true';
    return results.includes('unknown') ? 'unknown' : 'false';
  }
  if ('not' in condition) {
    const inner = evaluateCondition(condition.not, facts);
    if (inner === 'unknown') return 'unknown';
    return inner === 'true' ? 'false' : 'true';
  }
  return compare(condition, facts);
}

/**
 * Lists the facts a condition compares that the student's facts do not have.
 *
 * @param condition - A checked condition
 * @param facts - The student's facts
 * @returns Missing fact names, each once, in the order the condition names them
 */
export function missingFacts(condition: Condition, facts: StudentFacts): FactName[] {
  if ('all' in condition || 'any' in condition) {
    const children = 'all' in condition ? condition.all : condition.any;
    return [...new Set(children.flatMap((child) => missingFacts(child, facts)))];
  }
  if ('not' in condition) return missingFacts(condition.not, facts);
  if (condition.op === 'exists' || facts[condition.fact] !== undefined) return [];
  return [condition.fact];
}
