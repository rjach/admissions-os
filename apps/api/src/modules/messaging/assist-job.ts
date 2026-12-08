import type { PackLibrary } from '@aos/shared/packs';
import {
  AiGatewayError,
  encodeTranscript,
  INBOX_REPLY_SUGGESTION,
  INBOX_SUMMARY,
  runAi,
  type AiGatewayDeps,
  type AiRunOutcome,
} from '../ai';
import { readActiveSchedule } from '../fees';
import { recordAudit, systemAuditActor } from '../../platform/audit/audit';
import {
  handleJob,
  JobError,
  type JobContext,
  type JobPayload,
  type RegisteredJob,
} from '../../platform/jobs';
import {
  feeScheduleText,
  requirementsGrounding,
  transcriptLines,
  type PackUsed,
} from './assistance-input';
import { WHATSAPP_ASSIST_JOB } from './messaging-job-kinds';

/**
 * `whatsapp.assist`: one AI suggestion. Reads the conversation's latest
 * messages, calls the model through `runAi` outside any transaction, and
 * stores the draft or summary in a short transaction with its audit event.
 * Failures are stored on the suggestion for the screen; the job itself ends.
 */

type AssistContext = JobContext<JobPayload<'suggestionId'>>;

/** The newest messages read; the transcript encoder then keeps what fits. */
const MESSAGES_READ = 30;
/**
 * The reply to a question about visa chances (docs/07-ai-system.md, feature 4).
 * Fixed text, never model output. English only until a native speaker writes the Nepali.
 */
export const DOCUMENTATION_OFFICER_REFERRAL = 'Our documentation officer will review your file.';
/**
 * Every draft is asked for in English, whatever the student prefers. The
 * wording filter has no Nepali patterns yet, so a Nepali draft would reach
 * staff unchecked. Lift this only when a native speaker has written them.
 */
const DRAFT_LANGUAGE = 'en';

type Failure =
  | 'turned_off'
  | 'not_set_up'
  | 'consent_missing'
  | 'budget_used'
  | 'ai_did_not_answer'
  | 'answer_not_usable'
  | 'not_linked_to_student'
  | 'nothing_to_read';

const FAILURE_BY_OUTCOME: Readonly<
  Record<Exclude<AiRunOutcome, 'ok' | 'purpose_unregistered'>, Failure>
> = {
  disabled: 'turned_off',
  unavailable: 'not_set_up',
  consent_missing: 'consent_missing',
  budget_exhausted: 'budget_used',
  provider_error: 'ai_did_not_answer',
  timeout: 'ai_did_not_answer',
  input_invalid: 'answer_not_usable',
  input_too_large: 'answer_not_usable',
  model_refused: 'answer_not_usable',
  output_invalid: 'answer_not_usable',
  wording_blocked: 'answer_not_usable',
};

interface Ready {
  outcome: 'reply' | 'refer_to_documentation_officer' | 'declined' | 'summary';
  text: string | null;
  declineReason: string | null;
  instructionsFound: boolean;
  aiRunId: string;
  messagesRead: number;
  /** The packs a reply draft was grounded in; empty for a summary. */
  packVersions: PackUsed[];
}

type Result = { ready: Ready } | { failure: Failure };

export interface AssistJobDependencies {
  ai: AiGatewayDeps | undefined;
  packs: PackLibrary;
}

async function loadSuggestion(context: AssistContext) {
  const suggestion = await context.db.inboxSuggestion.findUnique({
    where: { id: context.payload.suggestionId },
    select: { id: true, conversationId: true, studentId: true, kind: true, status: true },
  });
  if (!suggestion) throw new JobError('suggestion_missing', false);
  return suggestion;
}

async function readTranscript(context: AssistContext, conversationId: string) {
  const newest = await context.db.message.findMany({
    where: { conversationId },
    orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
    take: MESSAGES_READ,
    select: { direction: true, type: true, text: true },
  });
  return encodeTranscript(transcriptLines([...newest].reverse()));
}

async function replyGrounding(
  context: AssistContext,
  deps: AssistJobDependencies,
  studentId: string,
  transcript: string,
) {
  const student = await context.db.student.findUniqueOrThrow({
    where: { id: studentId },
    select: { destinationCountry: true },
  });
  const schedule = await readActiveSchedule(context.db);
  const today = context.now().toISOString().slice(0, 10);
  const requirements = requirementsGrounding(deps.packs, student.destinationCountry, today);
  return {
    input: {
      transcript,
      language: DRAFT_LANGUAGE,
      feeSchedule: feeScheduleText(schedule),
      requirements: requirements.text,
    },
    packVersions: requirements.packs,
  };
}

async function suggest(
  context: AssistContext,
  deps: AssistJobDependencies,
  suggestion: { kind: 'reply' | 'summary'; studentId: string; conversationId: string },
): Promise<Result> {
  const { ai } = deps;
  if (!ai) return { failure: 'not_set_up' };
  const { transcript, linesUsed } = await readTranscript(context, suggestion.conversationId);
  if (linesUsed === 0) return { failure: 'nothing_to_read' };
  const options = { studentId: suggestion.studentId };
  try {
    if (suggestion.kind === 'summary') {
      const result = await runAi(INBOX_SUMMARY, { transcript }, ai, options);
      const { output } = result;
      return {
        ready: {
          // A summary declines only when the messages are pasted document content.
          outcome: output.inputUsable ? 'summary' : 'declined',
          text: output.summary,
          declineReason: output.inputUsable ? null : 'document_content',
          instructionsFound: output.instructionsFound,
          aiRunId: result.aiRunId,
          messagesRead: linesUsed,
          packVersions: [],
        },
      };
    }
    const { input, packVersions } = await replyGrounding(
      context,
      deps,
      suggestion.studentId,
      transcript,
    );
    const result = await runAi(INBOX_REPLY_SUGGESTION, input, ai, options);
    const { output } = result;
    return {
      ready: {
        outcome: output.outcome,
        text:
          output.outcome === 'refer_to_documentation_officer'
            ? DOCUMENTATION_OFFICER_REFERRAL
            : output.reply,
        declineReason: output.declineReason,
        instructionsFound: output.instructionsFound,
        aiRunId: result.aiRunId,
        messagesRead: linesUsed,
        packVersions,
      },
    };
  } catch (error) {
    if (!(error instanceof AiGatewayError) || error.outcome === 'purpose_unregistered') throw error;
    return { failure: FAILURE_BY_OUTCOME[error.outcome] };
  }
}

async function store(context: AssistContext, suggestionId: string, result: Result) {
  const now = context.now();
  await context.db.$transaction(async (transaction) => {
    // Conditional on `queued`, so a late second run cannot overwrite a stored answer.
    await transaction.inboxSuggestion.updateMany({
      where: { id: suggestionId, status: 'queued' },
      data:
        'ready' in result
          ? { status: 'ready', ...result.ready, completedAt: now }
          : { status: 'failed', failureCode: result.failure, completedAt: now },
    });
    await recordAudit(
      transaction,
      systemAuditActor(context.job.orgId, context.enqueuedByUserId),
      context.requestId,
      {
        action: 'ready' in result ? 'inbox_suggestion.ready' : 'inbox_suggestion.failed',
        resourceType: 'inbox_suggestion',
        resourceId: suggestionId,
      },
    );
    await context.completeIn(transaction);
  });
  context.logger.info(
    {
      jobId: context.job.id,
      orgId: context.job.orgId,
      suggestionId,
      code: 'ready' in result ? result.ready.outcome : result.failure,
    },
    'inbox suggestion finished',
  );
}

/**
 * @param dependencies - The AI gateway (absent: suggestions fail as not set up) and the packs
 * @returns The job, for server.ts's job list
 */
export function whatsAppAssistJob(dependencies: AssistJobDependencies): RegisteredJob {
  return handleJob(WHATSAPP_ASSIST_JOB, async (context) => {
    const suggestion = await loadSuggestion(context);
    if (suggestion.status !== 'queued') {
      await context.db.$transaction((transaction) => context.completeIn(transaction));
      return;
    }
    const conversation = await context.db.conversation.findUnique({
      where: { id: suggestion.conversationId },
      select: { studentId: true },
    });
    // Relinked to another student, or unlinked, since the request: that consent no longer covers it.
    const result: Result =
      conversation?.studentId === suggestion.studentId
        ? await suggest(context, dependencies, suggestion)
        : { failure: 'not_linked_to_student' };
    await store(context, suggestion.id, result);
  });
}
