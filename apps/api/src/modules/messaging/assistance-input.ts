import { formatNpr } from '@aos/shared';
import { packReviewStatus, resolveCorridor, type PackLibrary } from '@aos/shared/packs';
import type { TranscriptLine } from '../ai';

/**
 * What a suggested reply is grounded in (docs/07-ai-system.md, feature 4):
 * the organisation's own fee schedule and the country packs, both written as
 * plain text by code, and the conversation itself. Nothing else about the
 * student is sent.
 */

/** Nepal is the only source country in Release 1, as for checklists (area 2). */
const RELEASE_1_SOURCE_PACK = 'np';
const MAX_FEE_DESCRIPTION = 200;

export const NO_FEE_SCHEDULE =
  'No fee schedule is recorded. Do not state any fee: say the counsellor will confirm it.';
export const NO_DESTINATION =
  'No destination country is recorded for this student. Do not name any document: say the counsellor will confirm what is needed.';

export interface ScheduleItem {
  name: string;
  description: string | null;
  amountMinor: number;
  vatApplies: boolean;
}

/**
 * @param items - The active schedule, as `readActiveSchedule` returns it
 * @returns The `feeSchedule` input
 */
export function feeScheduleText(items: readonly ScheduleItem[]): string {
  if (items.length === 0) return NO_FEE_SCHEDULE;
  const lines = items.map((item) => {
    const vat = item.vatApplies ? ' (VAT applies)' : '';
    const description = item.description
      ? `. ${item.description.replace(/\s+/g, ' ').slice(0, MAX_FEE_DESCRIPTION)}`
      : '';
    return `- ${item.name}: ${formatNpr(item.amountMinor)}${vat}${description}`;
  });
  return ['Fee schedule of the consultancy. Amounts in Nepali rupees.', ...lines].join('\n');
}

/**
 * The documents the packs list for the student's corridor, without the
 * student's facts: a rule with a condition is marked "for some files only".
 * Each pack's version, review state and review date are stated, so a draft
 * or overdue pack is never presented as current (docs/06).
 *
 * @param packs - The validated packs
 * @param destinationCountry - The student's destination, or null
 * @param today - `YYYY-MM-DD`, UTC
 * @returns The `requirements` input
 */
export function requirementsText(
  packs: PackLibrary,
  destinationCountry: string | null,
  today: string,
): string {
  if (destinationCountry === null) return NO_DESTINATION;
  const resolved = resolveCorridor(packs, RELEASE_1_SOURCE_PACK, destinationCountry.toLowerCase());
  if (!resolved.ok) return NO_DESTINATION;
  const { corridor } = resolved;
  const versions = packReviewStatus(corridor.manifests, today)
    .map((pack) => {
      const state = pack.status === 'draft' ? 'draft, not reviewed' : pack.status;
      const overdue = pack.isPastReview ? ', PAST ITS REVIEW DATE' : '';
      return `${pack.code} ${pack.version} (${state}${overdue}, next review ${pack.nextReview})`;
    })
    .join(', ');
  const byType = new Map<string, boolean>();
  for (const { rule } of corridor.rules) {
    const code = rule.require.document_type;
    const always = rule.when === undefined;
    byType.set(code, (byType.get(code) ?? false) || always);
  }
  const lines = [...byType].map(([code, always]) => {
    const name = corridor.documentTypes.get(code)?.name_en ?? code;
    return `- ${name}${always ? '' : ' (for some files only)'}`;
  });
  return [`Documents listed by the country packs ${versions}.`, ...lines].join('\n');
}

/** A stored message, as the transcript needs it. */
export interface TranscriptMessage {
  direction: 'inbound' | 'outbound';
  type: string;
  text: string | null;
}

const MEDIA_NOTE: Readonly<Record<string, string>> = {
  document: '[sent a document in chat]',
  image: '[sent an image in chat]',
};

/**
 * Messages as transcript lines, oldest first. A document or image is a note,
 * never its content (the file is not downloaded).
 *
 * @param messages - Oldest first
 */
export function transcriptLines(messages: readonly TranscriptMessage[]): TranscriptLine[] {
  return messages.flatMap((message) => {
    const text = message.text ?? MEDIA_NOTE[message.type];
    if (text === undefined) return [];
    return [{ from: message.direction === 'inbound' ? 'contact' : 'staff', text }];
  });
}
