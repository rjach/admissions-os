import type { InboxAssistanceBlock, InboxSuggestion, InboxSuggestionKind } from '@aos/shared';
import {
  INBOX_SUGGESTION_DECLINE_REASONS,
  INBOX_SUGGESTION_FAILURES,
  INBOX_SUGGESTION_OUTCOMES,
} from '@aos/shared';
import {
  checkAiAvailability,
  INBOX_REPLY_SUGGESTION,
  INBOX_SUMMARY,
  type AiGatewayDeps,
} from '../ai';
import { PACK_STATUSES } from '@aos/shared/packs';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { enqueueJob, latestJobOn } from '../../platform/jobs';
import { loadVisibleConversation, type InboxViewer } from './inbox-scope';
import { WHATSAPP_ASSIST_JOB } from './messaging-job-kinds';

/**
 * AI suggestions on a conversation (docs/07-ai-system.md, feature 4): a reply
 * draft or a summary for the colleague taking it over. Only for a conversation
 * linked to a student whose current consent includes AI reading (release plan,
 * area 9). The route queues a `whatsapp.assist` job; the screen polls. Nothing
 * is ever sent by itself.
 */

const UNAVAILABLE_MESSAGES: Readonly<
  Record<Exclude<InboxAssistanceBlock, 'not_linked_to_student' | 'consent_missing'>, string>
> = {
  turned_off: 'AI suggestions are turned off for this organisation. Write the reply by hand.',
  not_set_up: 'AI is not set up. Write the reply by hand.',
  switched_off: 'AI suggestions are switched off. Write the reply by hand.',
  budget_used: 'The AI allowance for this month is used up. Write the reply by hand.',
};

/**
 * Why AI suggestions are not available for this conversation now, or null when they are.
 *
 * @param ai - The gateway, or undefined when it is not configured
 * @param studentId - The linked student, or null
 * @param kind - Which suggestion; the reply's checks stand for both on the detail view
 */
export async function assistanceBlock(
  ai: AiGatewayDeps | undefined,
  studentId: string | null,
  kind: InboxSuggestionKind = 'reply',
): Promise<InboxAssistanceBlock | null> {
  if (studentId === null) return 'not_linked_to_student';
  if (!ai) return 'not_set_up';
  const availability =
    kind === 'summary'
      ? await checkAiAvailability(INBOX_SUMMARY, ai, { studentId })
      : await checkAiAvailability(INBOX_REPLY_SUGGESTION, ai, { studentId });
  return availability.available ? null : availability.reason;
}

function refusal(block: InboxAssistanceBlock, conversationId: string): AppError {
  const logContext = { conversationId, reason: block };
  switch (block) {
    case 'not_linked_to_student':
      return new AppError(
        'whatsapp_not_linked_to_student',
        'AI suggestions need the conversation linked to a student',
        { logContext },
      );
    case 'consent_missing':
      return new AppError(
        'ai_consent_missing',
        'The student has not agreed to AI reading of their messages under the current notice. Write the reply by hand',
        { logContext },
      );
    case 'turned_off':
    case 'not_set_up':
    case 'switched_off':
    case 'budget_used':
      return new AppError('ai_unavailable', UNAVAILABLE_MESSAGES[block], { logContext });
  }
}

/**
 * Queues a suggestion.
 *
 * @returns The suggestion, `queued`
 * @throws AppError not_found outside scope; whatsapp_not_linked_to_student;
 *   ai_consent_missing; ai_unavailable when AI is off, not set up or over budget
 */
export async function requestSuggestion(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
  kind: InboxSuggestionKind,
  request: { ai: AiGatewayDeps | undefined; now: Date; requestId: string },
): Promise<{ suggestionId: string; status: 'queued' }> {
  const conversation = await loadVisibleConversation(db, viewer, conversationId);
  const block = await assistanceBlock(request.ai, conversation.studentId, kind);
  if (block !== null || conversation.studentId === null) {
    throw refusal(block ?? 'not_linked_to_student', conversation.id);
  }
  const suggestion = await db.inboxSuggestion.create({
    data: {
      orgId: viewer.actor.orgId,
      conversationId: conversation.id,
      studentId: conversation.studentId,
      kind,
      status: 'queued',
      requestedByMemberId: viewer.memberId,
    },
    select: { id: true },
  });
  await enqueueJob(
    db,
    { orgId: viewer.actor.orgId, userId: viewer.actor.userId, requestId: request.requestId },
    WHATSAPP_ASSIST_JOB,
    { suggestionId: suggestion.id },
    request.now,
  );
  return { suggestionId: suggestion.id, status: 'queued' };
}

function oneOf<TValue extends string>(
  values: readonly TValue[],
  value: string | null,
): TValue | null {
  return value !== null && (values as readonly string[]).includes(value) ? (value as TValue) : null;
}

/**
 * Whether the suggestion's job ended without storing an answer (every attempt
 * threw), so the screen stops polling a suggestion that will stay queued.
 */
async function jobGaveUp(db: TenantTransaction, suggestionId: string): Promise<boolean> {
  const job = await latestJobOn(db, WHATSAPP_ASSIST_JOB, suggestionId);
  return job?.status === 'failed';
}

/**
 * One suggestion on a conversation the person may see.
 *
 * @throws AppError not_found outside scope, or for a suggestion of another conversation
 */
export async function readSuggestion(
  db: TenantTransaction,
  viewer: InboxViewer,
  conversationId: string,
  suggestionId: string,
): Promise<InboxSuggestion> {
  const conversation = await loadVisibleConversation(db, viewer, conversationId);
  const row = await db.inboxSuggestion.findFirst({
    where: { id: suggestionId, conversationId: conversation.id },
    select: {
      id: true,
      kind: true,
      status: true,
      outcome: true,
      text: true,
      declineReason: true,
      instructionsFound: true,
      failureCode: true,
      packVersions: true,
      createdAt: true,
    },
  });
  if (!row) throw notFound('Suggestion', { suggestionId });
  const interrupted = row.status === 'queued' && (await jobGaveUp(db, row.id));
  return {
    id: row.id,
    kind: row.kind,
    status: interrupted ? 'failed' : row.status,
    outcome: oneOf(INBOX_SUGGESTION_OUTCOMES, row.outcome),
    text: row.text,
    declineReason: oneOf(INBOX_SUGGESTION_DECLINE_REASONS, row.declineReason),
    instructionsFound: row.instructionsFound,
    failure: interrupted ? 'interrupted' : oneOf(INBOX_SUGGESTION_FAILURES, row.failureCode),
    packs: row.packVersions.map((pack) => ({
      id: pack.code,
      version: pack.version,
      // A status this code does not know is shown as the stricter one.
      reviewStatus: oneOf(PACK_STATUSES, pack.status) ?? 'draft',
      nextReviewOn: pack.nextReview === '' ? null : pack.nextReview,
    })),
    aiProduced: true,
    createdAt: row.createdAt.toISOString(),
  };
}
