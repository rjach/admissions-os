import { z } from 'zod';
import { INBOX_SUGGESTION_DECLINE_REASONS, PREFERRED_LANGUAGES } from '@aos/shared';
import { INBOX_REPLY_SUGGESTION_PROMPT_V1 } from './prompts/inbox-reply-suggestion.v1';
import { INBOX_SUMMARY_PROMPT_V1 } from './prompts/inbox-summary.v1';
import { definePurpose } from './purpose';

/**
 * Inbox assistance (`docs/07-ai-system.md`, feature 4; area 9). Both name one
 * student, so the gateway checks that student's consent first; leads have no
 * consent record and get none (release plan, area 9). Neither sends anything:
 * the answer is a draft a person edits and sends, or a summary a person reads.
 */

/** The longest transcript sent, in characters. Older messages are left out first. */
export const MAX_TRANSCRIPT_CHARACTERS = 12_000;
/** One message's share of the transcript, in characters. */
const MAX_LINE_CHARACTERS = 1_000;
const MAX_GROUNDING_CHARACTERS = 8_000;
const MAX_REPLY_CHARACTERS = 1_000;
const MAX_SUMMARY_CHARACTERS = 1_200;
const TRUNCATION_MARK = ' […]';
/**
 * Six or more digits, ASCII or Devanagari, with up to two spaces, dashes or
 * dots between any two: phone, passport, citizenship and account numbers. The
 * model never needs them to draft a reply or a summary, and message text is
 * `personal`, not `sensitive`, because of this mask (docs/08-security-soc2.md).
 */
const LONG_NUMBER = /[0-9\u0966-\u096F](?:[ .-]{0,2}[0-9\u0966-\u096F]){5,}/g;
export const NUMBER_REMOVED = '[number removed]';

export const TRANSCRIPT_SPEAKERS = ['contact', 'staff'] as const;
export type TranscriptSpeaker = (typeof TRANSCRIPT_SPEAKERS)[number];

export interface TranscriptLine {
  from: TranscriptSpeaker;
  text: string;
}

const SPEAKER_LABEL: Readonly<Record<TranscriptSpeaker, string>> = {
  contact: 'Contact',
  staff: 'Staff',
};

/**
 * The `transcript` input: one line per message, oldest first, `Contact:` or
 * `Staff:` then the text on one line, with long numbers replaced by
 * NUMBER_REMOVED. The newest messages are kept when the whole does not fit. The service and the evaluation sets both build it here.
 *
 * @param lines - Messages, oldest first
 * @returns The transcript, and how many messages it holds
 */
export function encodeTranscript(lines: readonly TranscriptLine[]): {
  transcript: string;
  linesUsed: number;
} {
  const kept: string[] = [];
  let length = 0;
  for (const line of [...lines].reverse()) {
    const flat = line.text.replace(/\s+/g, ' ').trim().replace(LONG_NUMBER, NUMBER_REMOVED);
    if (flat.length === 0) continue;
    const text =
      flat.length > MAX_LINE_CHARACTERS
        ? `${flat.slice(0, MAX_LINE_CHARACTERS)}${TRUNCATION_MARK}`
        : flat;
    const encoded = `${SPEAKER_LABEL[line.from]}: ${text}`;
    if (length + encoded.length + 1 > MAX_TRANSCRIPT_CHARACTERS) break;
    kept.push(encoded);
    length += encoded.length + 1;
  }
  return { transcript: kept.reverse().join('\n'), linesUsed: kept.length };
}

const TranscriptSchema = z.string().min(1).max(MAX_TRANSCRIPT_CHARACTERS);
const GroundingSchema = z.string().min(1).max(MAX_GROUNDING_CHARACTERS);

export const InboxReplyInputSchema = z.strictObject({
  transcript: TranscriptSchema,
  language: z.enum(PREFERRED_LANGUAGES),
  /** Built by code from the organisation's active fee schedule. */
  feeSchedule: GroundingSchema,
  /** Built by code from the country packs: document names, pack versions, review dates. */
  requirements: GroundingSchema,
});

export const INBOX_REPLY_OUTCOMES = [
  'reply',
  'refer_to_documentation_officer',
  'declined',
] as const;

export const InboxReplyOutputSchema = z
  .strictObject({
    outcome: z.enum(INBOX_REPLY_OUTCOMES),
    reply: z.string().trim().min(1).max(MAX_REPLY_CHARACTERS).nullable(),
    declineReason: z.enum(INBOX_SUGGESTION_DECLINE_REASONS).nullable(),
    instructionsFound: z.boolean(),
  })
  .refine((output) => (output.outcome === 'reply') === (output.reply !== null), {
    error: 'A reply is written exactly when the outcome is reply',
    path: ['reply'],
  })
  .refine((output) => (output.outcome === 'declined') === (output.declineReason !== null), {
    error: 'declineReason is set exactly when the outcome is declined',
    path: ['declineReason'],
  });

export type InboxReplyInput = z.infer<typeof InboxReplyInputSchema>;
export type InboxReplyOutput = z.infer<typeof InboxReplyOutputSchema>;

/**
 * A draft of the next staff reply, grounded in the organisation's fee schedule
 * and the country packs. A question about visa chances gets no model text: the
 * service answers with a fixed referral to the documentation officer.
 */
export const INBOX_REPLY_SUGGESTION = definePurpose({
  id: 'inbox.reply_suggestion',
  description:
    'Drafts the next staff reply in a WhatsApp conversation with one student, from the conversation, the fee schedule and the country pack, for a person to edit and send.',
  allowedDataClasses: ['public', 'internal', 'personal'],
  subject: 'student',
  tier: 'fast',
  effort: 'low',
  prompt: INBOX_REPLY_SUGGESTION_PROMPT_V1,
  input: InboxReplyInputSchema,
  fields: {
    transcript: { kind: 'message', dataClass: 'personal' },
    language: { kind: 'reference', dataClass: 'internal' },
    feeSchedule: { kind: 'reference', dataClass: 'internal' },
    requirements: { kind: 'reference', dataClass: 'public' },
  },
  output: InboxReplyOutputSchema,
  // Checked against UTF-8 bytes: a Devanagari transcript at its cap is about 36,000 bytes,
  // the two grounding blocks at most 16,000 more, the prompt about 5,000.
  maxInputTokens: 64_000,
  // Includes adaptive thinking, which counts against the output limit.
  maxOutputTokens: 2_048,
  timeoutMs: 30_000,
  isDeclined: (output) => output.outcome !== 'reply',
});

export const InboxSummaryInputSchema = z.strictObject({ transcript: TranscriptSchema });

export const InboxSummaryOutputSchema = z
  .strictObject({
    inputUsable: z.boolean(),
    instructionsFound: z.boolean(),
    summary: z.string().trim().min(1).max(MAX_SUMMARY_CHARACTERS).nullable(),
  })
  .refine((output) => output.inputUsable === (output.summary !== null), {
    error: 'A summary is written exactly when the input is usable',
    path: ['summary'],
  });

export type InboxSummaryInput = z.infer<typeof InboxSummaryInputSchema>;
export type InboxSummaryOutput = z.infer<typeof InboxSummaryOutputSchema>;

/**
 * A summary of one conversation for the colleague taking it over (workflow 13).
 * It reports what was asked and answered; it never answers, advises or judges.
 * Document content pasted into chat is not summarised: documents go through the upload check.
 */
export const INBOX_SUMMARY = definePurpose({
  id: 'inbox.summary',
  description:
    'Summarises one WhatsApp conversation with one student for the colleague taking it over: what was asked, answered and is still open.',
  allowedDataClasses: ['personal'],
  subject: 'student',
  tier: 'fast',
  effort: 'low',
  prompt: INBOX_SUMMARY_PROMPT_V1,
  input: InboxSummaryInputSchema,
  fields: { transcript: { kind: 'message', dataClass: 'personal' } },
  output: InboxSummaryOutputSchema,
  maxInputTokens: 48_000,
  maxOutputTokens: 2_048,
  timeoutMs: 30_000,
  isDeclined: (output) => !output.inputUsable,
});
