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

export const PACK_NOT_CURRENT =
  'A country pack for this student is a draft or past its review date, so its document list is not current. Do not name any document: say the counsellor will confirm what is needed.';

/** A pack a draft was grounded in, as stored on the suggestion. */
export interface PackUsed {
  code: string;
  version: string;
  status: 'draft' | 'released';
  nextReview: string;
}

/** The `requirements` input and the packs behind it. */
export interface RequirementsGrounding {
  text: string;
  packs: PackUsed[];
}

/**
 * The documents the packs list for the student's corridor, without the
 * student's facts: a rule with a condition is marked "for some files only".
 * When any pack is a draft or past its review date, no document is listed
 * and the model is told to name none (docs/06: such a pack is never presented
 * as current). Either way the packs used are returned, to store on the
 * suggestion.
 *
 * @param packs - The validated packs
 * @param destinationCountry - The student's destination, or null
 * @param today - `YYYY-MM-DD`, UTC
 * @returns The `requirements` input and the packs it was built from
 */
export function requirementsGrounding(
  packs: PackLibrary,
  destinationCountry: string | null,
  today: string,
): RequirementsGrounding {
  if (destinationCountry === null) return { text: NO_DESTINATION, packs: [] };
  const resolved = resolveCorridor(packs, RELEASE_1_SOURCE_PACK, destinationCountry.toLowerCase());
  if (!resolved.ok) return { text: NO_DESTINATION, packs: [] };
  const { corridor } = resolved;
  const reviews = packReviewStatus(corridor.manifests, today);
  const used = reviews.map(({ code, version, status, nextReview }) => ({
    code,
    version,
    status,
    nextReview,
  }));
  if (reviews.some((pack) => pack.status === 'draft' || pack.isPastReview)) {
    return { text: PACK_NOT_CURRENT, packs: used };
  }
  const versions = reviews
    .map((pack) => `${pack.code} ${pack.version} (${pack.status}, next review ${pack.nextReview})`)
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
  return {
    text: [`Documents listed by the country packs ${versions}.`, ...lines].join('\n'),
    packs: used,
  };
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
  audio: '[sent a voice message]',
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
