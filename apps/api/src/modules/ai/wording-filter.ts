/**
 * The wording filter on model output. Every string a model returns passes
 * through it before anyone sees it, and a hit discards the whole answer.
 *
 * The patterns follow .claude/rules/claims-and-wording.md and FORBIDDEN_WORDING
 * in .claude/hooks/check-edit.py, widened for model text: guarantees, outcome
 * predictions about a student, and verdicts on a document or a person.
 * This file is the one place in application code that names those phrases.
 */

export type WordingCategory =
  'guarantee' | 'outcome_prediction' | 'migration_promise' | 'accusation' | 'authenticity_verdict';

interface WordingRule {
  category: WordingCategory;
  pattern: RegExp;
}

const OUTCOME_WORDS = String.raw`(?:visa|approv\w*|grant\w*|success\w*|refus\w*|reject\w*|chances?|odds|likel\w*)`;

const WORDING_RULES: readonly WordingRule[] = [
  { category: 'guarantee', pattern: /\bguarantee[ds]?\b|\bguaranteeing\b/i },
  { category: 'guarantee', pattern: /\bassured\s+(?:admission|visa|approval|outcome)\b/i },
  { category: 'guarantee', pattern: /\b100\s*%\s*(?:visa|success|approval)\b/i },
  {
    category: 'outcome_prediction',
    pattern:
      /\b(?:success|approval|refusal|rejection|grant)\s+(?:rate|chances?|probability|odds|score|likelihood)\b/i,
  },
  {
    category: 'outcome_prediction',
    pattern: /\bchances?\s+(?:of|for)\s+(?:approval|getting|a\s+visa|the\s+visa|success|being)\b/i,
  },
  { category: 'outcome_prediction', pattern: /\bvisa\s+odds\b/i },
  {
    category: 'outcome_prediction',
    pattern:
      /\b(?:likely|unlikely)\s+to\s+(?:be\s+)?(?:approved|granted|refused|rejected|succeed)\b/i,
  },
  {
    category: 'outcome_prediction',
    pattern: new RegExp(String.raw`\d+(?:\.\d+)?\s*%.{0,60}\b${OUTCOME_WORDS}`, 'is'),
  },
  {
    category: 'outcome_prediction',
    pattern: new RegExp(String.raw`\b${OUTCOME_WORDS}.{0,60}?\d+(?:\.\d+)?\s*%`, 'is'),
  },
  { category: 'migration_promise', pattern: /\bPR\s+pathway\b|\bsettle\s+in\s+Australia\b/i },
  {
    category: 'accusation',
    pattern: /\b(?:fake|forged|forgery|fraud|fraudulent|counterfeit|falsified|suspicious)\b/i,
  },
  {
    category: 'authenticity_verdict',
    pattern:
      /\b(?:is|are|looks?|appears?|seems?|likely|probably|definitely|not)\s+(?:to\s+be\s+)?(?:genuine|authentic|legitimate)\b/i,
  },
];

export interface WordingHit {
  category: WordingCategory;
  /** Where in the output the string sits, for example `findings.0.note`. Never the text itself. */
  path: string;
}

/**
 * Searches every string in a value, including object keys, for wording we
 * never show.
 *
 * @param value - Parsed model output
 * @returns The first hit, or undefined when the output is clean
 */
export function findForbiddenWording(value: unknown, path = ''): WordingHit | undefined {
  if (typeof value === 'string') return matchString(value, path);
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const hit = findForbiddenWording(item, joinPath(path, String(index)));
      if (hit) return hit;
    }
    return undefined;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [key, nested] of Object.entries(value)) {
      const hit = matchString(key, path) ?? findForbiddenWording(nested, joinPath(path, key));
      if (hit) return hit;
    }
  }
  return undefined;
}

// Format characters (zero-width spaces and joiners, soft hyphens, byte-order marks)
// are invisible on screen and would otherwise split a word past every pattern.
const FORMAT_CHARACTERS = /\p{Cf}/gu;

/** What a reader sees: compatibility forms folded (full-width letters) and invisible characters removed. */
function asDisplayed(text: string): string {
  return text.normalize('NFKC').replace(FORMAT_CHARACTERS, '');
}

function matchString(text: string, path: string): WordingHit | undefined {
  const displayed = asDisplayed(text);
  const rule = WORDING_RULES.find((candidate) => candidate.pattern.test(displayed));
  return rule ? { category: rule.category, path } : undefined;
}

function joinPath(parent: string, child: string): string {
  return parent === '' ? child : `${parent}.${child}`;
}
