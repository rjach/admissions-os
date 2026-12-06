import { evaluateCondition, missingFacts } from './conditions';
import { type Corridor, type PackVersion } from './corridor';
import { type FactName, type StudentFacts } from './facts';
import { type Confidence } from './schemas';

/** Why a document is on the checklist: one rule that requires it. */
export interface ChecklistReason {
  ruleId: string;
  packCode: string;
  reasonEn: string;
  sourceIds: readonly string[];
  retrievedOn: string;
  confidence: Confidence;
}

/** One document type the student's file needs, with every rule that asks for it. */
export interface ChecklistItem {
  documentType: string;
  nameEn: string;
  withTranslation: boolean;
  reasons: ChecklistReason[];
}

/** A rule that could not be decided because the student's facts are incomplete. */
export interface UndeterminedRule {
  ruleId: string;
  documentType: string;
  missingFacts: FactName[];
}

export interface Checklist {
  packVersions: readonly PackVersion[];
  items: ChecklistItem[];
  /** Only rules whose document is not already required by another rule. */
  undetermined: UndeterminedRule[];
}

/**
 * Builds a student's document checklist for a corridor. A rule without a
 * condition always applies. A rule over a missing fact is listed as
 * undetermined, with the facts to collect, rather than silently dropped.
 *
 * @param corridor - From resolveCorridor
 * @param facts - The student's facts, parsed with StudentFactsSchema
 * @returns Required documents in rule order, undetermined rules, and the pack versions used
 */
export function buildChecklist(corridor: Corridor, facts: StudentFacts): Checklist {
  const items = new Map<string, ChecklistItem>();
  const undetermined: UndeterminedRule[] = [];

  for (const { packCode, rule } of corridor.rules) {
    const documentType = rule.require.document_type;
    const truth = rule.when === undefined ? 'true' : evaluateCondition(rule.when, facts);
    if (truth === 'false') continue;
    if (truth === 'unknown' && rule.when !== undefined) {
      undetermined.push({
        ruleId: rule.id,
        documentType,
        missingFacts: missingFacts(rule.when, facts),
      });
      continue;
    }
    const type = corridor.documentTypes.get(documentType);
    if (!type) throw new Error(`Rule ${rule.id} requires unknown document type ${documentType}`);
    const item = items.get(documentType) ?? {
      documentType,
      nameEn: type.name_en,
      withTranslation: type.translation_required,
      reasons: [],
    };
    item.withTranslation ||= rule.require.with_translation === true;
    item.reasons.push({
      ruleId: rule.id,
      packCode,
      reasonEn: rule.reason_en,
      sourceIds: rule.source_ids,
      retrievedOn: rule.retrieved_on,
      confidence: rule.confidence,
    });
    items.set(documentType, item);
  }

  return {
    packVersions: corridor.packVersions,
    items: [...items.values()],
    undetermined: undetermined.filter((entry) => !items.has(entry.documentType)),
  };
}
