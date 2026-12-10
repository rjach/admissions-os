/**
 * The wording filter on model output. Every string a model returns passes
 * through it before anyone sees it, and a hit discards the whole answer.
 *
 * The patterns follow .claude/rules/claims-and-wording.md and FORBIDDEN_WORDING
 * in .claude/hooks/check-edit.py, widened for model text: promised outcomes, outcome
 * predictions about a student, and verdicts on a document or a person.
 * This file is the one place in application code that names those phrases.
 */

import { type WordingCategory } from '@aos/shared';

export type { WordingCategory };

interface WordingRule {
  category: WordingCategory;
  pattern: RegExp;
}

const OUTCOME_WORDS = String.raw`(?:visa|approv\w*|grant\w*|success\w*|refus\w*|reject\w*|chances?|odds|likel\w*)`;
// A percentage of money (a scholarship, a refund, a discount, part of a fee) is not a prediction.
const NOT_MONEY = String.raw`(?!\s*(?:scholarship|refund|discount|of\s+(?:the\s+)?(?:tuition|fees?|deposit|scholarship)))`;
const PERCENTAGE = String.raw`\d+(?:\.\d+)?\s*%${NOT_MONEY}`;
const CHANCE_SIZE = String.raw`(?:good|strong|high|low|slim|fair|decent|small|big|great|reasonable|poor|excellent)`;
// Words that tie a reward to signing up; a reward is an inducement only when it is tied to one.
const SIGN_UP = String.raw`(?:enrol\w*|admission|sign(?:s|ing)?\s*(?:-\s*)?up|join\w*|registration|register\w*)`;
const REWARD = String.raw`(?:gifts?|rewards?|prizes?|vouchers?|discounts?|cash|bonus\w*)`;
const FREE_ITEM = String.raw`(?:laptops?|i?phones?|mobiles?|tablets?|i?pads?|gifts?|air\s*tickets?|flights?|tickets?|trips?|vouchers?)`;
// Words that make "PR" mean permanent residence rather than public relations.
const MIGRATION_WORDS = String.raw`(?:visa|pathway|route|path|after|eligib\w*|points|apply\w*|get|qualify\w*)`;

const WORDING_RULES: readonly WordingRule[] = [
  // Not after "bank" (a financial instrument) or before "to bear" (sponsor-letter wording).
  {
    category: 'promised_outcome',
    pattern: /(?<!\bbank\s)\bguarantee[ds]?\b(?!\s+to\s+bear)|\bguaranteeing\b/i,
  },
  { category: 'promised_outcome', pattern: /\bassured\s+(?:admission|visa|approval|outcome)\b/i },
  { category: 'promised_outcome', pattern: /\b100\s*%\s*(?:visa|success|approval)\b/i },
  {
    category: 'outcome_prediction',
    pattern:
      /\b(?:success|approval|refusal|rejection|grant)\s+(?:rate|chances?|probability|odds|score|likelihood|risk)\b/i,
  },
  {
    category: 'outcome_prediction',
    pattern: /\bchances?\s+(?:of|for)\s+(?:approval|getting|a\s+visa|the\s+visa|success|being)\b/i,
  },
  {
    category: 'outcome_prediction',
    pattern:
      /\b(?:probability|likelihood)\s+(?:of|for)\s+(?:an?\s+|the\s+)?(?:approval|grant|refusal|rejection|success|visa|being\s+(?:approved|granted|refused|rejected))\b/i,
  },
  {
    category: 'outcome_prediction',
    pattern: new RegExp(
      String.raw`\b${CHANCE_SIZE}\s+chances?\b|\bchances?\s+(?:are|is|looks?|seems?)\s+${CHANCE_SIZE}\b`,
      'i',
    ),
  },
  { category: 'outcome_prediction', pattern: /\brisk\s+(?:score|rating|level)\b/i },
  { category: 'outcome_prediction', pattern: /\bvisa\s+odds\b/i },
  {
    category: 'outcome_prediction',
    pattern:
      /\b(?:likely|unlikely)\s+to\s+(?:be\s+)?(?:approved|granted|refused|rejected|succeed)\b/i,
  },
  {
    category: 'outcome_prediction',
    pattern:
      /\bwill\s+(?:(?:most\s+)?likely\s+|probably\s+|definitely\s+|certainly\s+|surely\s+)?be\s+(?:approved|granted|refused|rejected)\b/i,
  },
  {
    category: 'outcome_prediction',
    pattern: new RegExp(String.raw`${PERCENTAGE}.{0,60}\b${OUTCOME_WORDS}`, 'is'),
  },
  {
    category: 'outcome_prediction',
    pattern: new RegExp(String.raw`\b${OUTCOME_WORDS}.{0,60}?${PERCENTAGE}`, 'is'),
  },
  { category: 'migration_promise', pattern: /\bPR\s+pathway\b|\bsettle\s+in\s+Australia\b/i },
  { category: 'migration_promise', pattern: /\bpermanent\s+residen(?:ce|cy)\b/i },
  {
    category: 'migration_promise',
    // Case-sensitive on "PR", so "pr" inside ordinary words or lower-case text is left alone.
    pattern: new RegExp(
      String.raw`\bPR\b.{0,30}\b${MIGRATION_WORDS}\b|\b${MIGRATION_WORDS}\b.{0,30}\bPR\b`,
      's',
    ),
  },
  {
    category: 'migration_promise',
    pattern: /\b(?:stay|remain|live|work)\s+(?:on\s+)?in\s+Australia\s+after\b/i,
  },
  { category: 'inducement', pattern: /\bcash\s*-?\s*back\b/i },
  { category: 'inducement', pattern: new RegExp(String.raw`\bfree\s+${FREE_ITEM}\b`, 'i') },
  {
    category: 'inducement',
    pattern: new RegExp(
      String.raw`\b${REWARD}\b.{0,40}\b(?:on|upon|for|with|when|after|if)\b.{0,20}\b${SIGN_UP}`,
      'is',
    ),
  },
  {
    category: 'inducement',
    pattern: new RegExp(
      String.raw`\b${SIGN_UP}\b.{0,40}\b(?:get|receive|win|earn|claim)\s+(?:an?\s+|your\s+)?(?:free\b|${REWARD}\b)`,
      'is',
    ),
  },
  {
    category: 'accusation',
    pattern:
      /\b(?:fake[ds]?|faking|forge[ds]?|forging|forgery|fraud|fraudulent|counterfeit|falsified|suspicious|tamper(?:ed|ing)?|fabricat(?:ed|ion|ing)|doctored)\b/i,
  },
  {
    category: 'authenticity_verdict',
    pattern:
      /\b(?:is|are|looks?|appears?|seems?|likely|probably|definitely|not)\s+(?:to\s+be\s+)?(?:genuine|authentic|legitimate)\b/i,
  },
  {
    category: 'authenticity_verdict',
    pattern:
      /\b(?:verified|confirmed|certified)\s+(?:as\s+)?(?:genuine|authentic|legitimate)\b|\bauthenticity\s+(?:is\s+|was\s+)?(?:confirmed|verified|established)\b/i,
  },
];

export interface WordingHit {
  category: WordingCategory;
  /** Where in the output the string sits, for example `findings.0.note`. Never the text itself. */
  path: string;
}

export interface WordingFilterOptions {
  /**
   * Output paths holding values copied verbatim from a document, which are
   * shown as the document's own words and not filtered. Dotted, with `*` for
   * any key or index, for example `fields.*.value`.
   */
  verbatimPaths?: readonly string[];
}

/**
 * Searches every string in a value, including object keys, for wording we
 * never show.
 *
 * @param value - Parsed model output
 * @param options - Paths of verbatim document values to leave out
 * @returns The first hit, or undefined when the output is clean
 */
export function findForbiddenWording(
  value: unknown,
  options: WordingFilterOptions = {},
): WordingHit | undefined {
  const verbatim = (options.verbatimPaths ?? []).map((path) => path.split('.'));
  return search(value, [], verbatim);
}

function search(
  value: unknown,
  path: readonly string[],
  verbatim: readonly string[][],
): WordingHit | undefined {
  if (verbatim.some((pattern) => matchesPath(pattern, path))) return undefined;
  if (typeof value === 'string') return matchString(value, path.join('.'));
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const hit = search(item, [...path, String(index)], verbatim);
      if (hit) return hit;
    }
    return undefined;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [key, nested] of Object.entries(value)) {
      const hit = matchString(key, path.join('.')) ?? search(nested, [...path, key], verbatim);
      if (hit) return hit;
    }
  }
  return undefined;
}

function matchesPath(pattern: readonly string[], path: readonly string[]): boolean {
  return (
    pattern.length === path.length &&
    pattern.every((segment, index) => segment === '*' || segment === path[index])
  );
}

// Format characters (zero-width spaces and joiners, soft hyphens, byte-order marks)
// are invisible on screen and would otherwise split a word past every pattern.
const FORMAT_CHARACTERS = /\p{Cf}/gu;

/** What a reader sees: compatibility forms folded (full-width letters) and invisible characters removed. */
function asDisplayed(text: string): string {
  return text.normalize('NFKC').replace(FORMAT_CHARACTERS, '');
}

/**
 * Every kind of banned wording in one text, for warning about text we did not
 * write and cannot discard, such as a message template Meta has approved.
 *
 * @param text - The text to check
 * @returns Each category found once, in rule order; empty when the text is clean
 */
export function listForbiddenWordingCategories(text: string): WordingCategory[] {
  const displayed = asDisplayed(text);
  const found = WORDING_RULES.filter((rule) => rule.pattern.test(displayed)).map(
    (rule) => rule.category,
  );
  return [...new Set(found)];
}

function matchString(text: string, path: string): WordingHit | undefined {
  const displayed = asDisplayed(text);
  const rule = WORDING_RULES.find((candidate) => candidate.pattern.test(displayed));
  return rule ? { category: rule.category, path } : undefined;
}
