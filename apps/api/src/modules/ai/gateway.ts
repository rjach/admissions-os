import { randomBytes } from 'node:crypto';
import { type ErrorCode, type FieldIssue } from '@aos/shared';
import { requireOrgId } from '../../platform/context';
import { AppError } from '../../platform/errors';
import { type AiConfig } from './config';
import { toProviderJsonSchema } from './json-schema';
import { costInMinorUnits, type ModelPrice, type TokenUsage } from './pricing';
import { ProviderError, type ModelProvider, type ModelRequest } from './provider';
import {
  ATTACHMENT_MEDIA_TYPES,
  type AiPurpose,
  type AttachmentMediaType,
  type PurposeRegistry,
} from './purpose';
import { type AiRunOutcome, type AiRunStore } from './run-store';
import { buildUntrustedMessage, type UntrustedValue } from './untrusted';
import { findForbiddenWording } from './wording-filter';

const BOUNDARY_BYTES = 16;
// One retry on an invalid answer: structured output makes a second failure a real fault, not noise.
const MAX_ATTEMPTS = 2;

export interface AiGatewayDeps {
  registry: PurposeRegistry;
  config: AiConfig;
  /** Undefined when no API key is configured. */
  provider: ModelProvider | undefined;
  runs: AiRunStore;
  /** The per-feature, per-tenant kill switch. */
  isKillSwitchOn: (purposeId: string, orgId: string) => Promise<boolean>;
  /**
   * Whether the student has consented to AI processing for this purpose and to
   * sending their data abroad. Asked before any purpose whose subject is a student.
   */
  hasAiConsent: (input: {
    orgId: string;
    studentId: string;
    purposeId: string;
  }) => Promise<boolean>;
  now: () => Date;
}

/** One stored file for a purpose that reads one. Never logged, never recorded. */
export interface AiAttachment {
  mediaType: AttachmentMediaType;
  bytes: Uint8Array;
  pages: number;
}

/** What a call is about, beyond its input fields. */
export interface AiCallOptions {
  /** Required by a purpose whose subject is a student: the one student whose data is sent. */
  studentId?: string;
  /** Required by a purpose that reads a file, refused by any other. */
  attachment?: AiAttachment;
}

/** A validated answer. `aiProduced` is there so every screen can mark it as AI output. */
export interface AiResult<TOutput> {
  output: TOutput;
  aiProduced: true;
  purposeId: string;
  promptVersion: string;
  model: string;
  /** The AiRun record of this call, which saved results refer to. */
  aiRunId: string;
}

const OUTCOME_ERRORS: Record<Exclude<AiRunOutcome, 'ok'>, { code: ErrorCode; message: string }> = {
  purpose_unregistered: { code: 'internal', message: 'Something went wrong' },
  disabled: { code: 'ai_unavailable', message: 'This AI step is switched off. Do it by hand.' },
  unavailable: { code: 'ai_unavailable', message: 'AI is not set up. Do this step by hand.' },
  budget_exhausted: {
    code: 'ai_unavailable',
    message: 'The AI allowance for this month is used up. Do this step by hand.',
  },
  consent_missing: {
    code: 'ai_unavailable',
    message: 'The student has not consented to AI reading. Do this step by hand.',
  },
  input_invalid: { code: 'invalid_input', message: 'The input for this AI step is not valid' },
  input_too_large: { code: 'invalid_input', message: 'The input is too long for this AI step' },
  provider_error: {
    code: 'ai_unavailable',
    message: 'The AI service did not answer. Do this step by hand.',
  },
  timeout: {
    code: 'ai_unavailable',
    message: 'The AI service took too long. Do this step by hand.',
  },
  model_refused: { code: 'ai_output_rejected', message: 'The AI service declined this request' },
  output_invalid: { code: 'ai_output_rejected', message: 'The AI answer was not usable' },
  wording_blocked: { code: 'ai_output_rejected', message: 'The AI answer was not usable' },
};

/**
 * A gateway call that ended without a usable answer. `code` tells the caller
 * what to do (`ai_unavailable`: do the step by hand); `outcome` is what the AiRun records.
 */
export class AiGatewayError extends AppError {
  readonly outcome: Exclude<AiRunOutcome, 'ok'>;

  constructor(
    outcome: Exclude<AiRunOutcome, 'ok'>,
    purposeId: string,
    details: { issues?: FieldIssue[]; cause?: unknown } = {},
  ) {
    const { code, message } = OUTCOME_ERRORS[outcome];
    super(code, message, {
      ...(details.issues ? { issues: details.issues } : {}),
      logContext: { purposeId, outcome },
    });
    this.name = 'AiGatewayError';
    this.outcome = outcome;
    if (details.cause !== undefined) this.cause = details.cause;
  }
}

/**
 * The single path to a model. Checks, in order: tenant, registry, kill switch,
 * configuration, the student's consent, input, attachment, size, budget. Then calls the provider with a timeout,
 * validates the answer against the purpose's schema (one retry), runs the
 * wording filter, and records an AiRun for every outcome after the tenant is known.
 *
 * @param purpose - A registered purpose
 * @param input - The input, unvalidated; it is parsed with the purpose's schema
 * @param deps - Registry, settings, provider, run store, kill switch, consent and clock
 * @param options - The student the call is about, and the file it reads
 * @returns The validated, filtered answer, marked as AI-produced, with its AiRun ID
 * @throws TenantContextMissingError outside a tenant context
 * @throws AiGatewayError for every other refusal or failure; `ai_unavailable` means fall back to the manual step
 */
export async function runAi<TInput extends Partial<Record<string, string>>, TOutput>(
  purpose: AiPurpose<TInput, TOutput>,
  input: unknown,
  deps: AiGatewayDeps,
  options: AiCallOptions = {},
): Promise<AiResult<TOutput>> {
  const orgId = requireOrgId(`ai.${purpose.id}`);
  const startedAt = deps.now().getTime();
  const model = deps.config.models[purpose.tier];
  const usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
  // Tokens of attempts that failed after the request left, which the provider may have
  // billed without telling us. Charged at the purpose's limits; never recorded as tokens.
  const assumedUsage: TokenUsage = { inputTokens: 0, outputTokens: 0 };

  const period = monthOf(deps.now());
  let reservedMinorUnits = 0;

  const finish = async (outcome: AiRunOutcome): Promise<string> => {
    const costMinorUnits = costInMinorUnits(model.price, {
      inputTokens: usage.inputTokens + assumedUsage.inputTokens,
      outputTokens: usage.outputTokens + assumedUsage.outputTokens,
    });
    // Settled before the record, so a failed record cannot leave the reservation held.
    if (reservedMinorUnits > 0) {
      await deps.runs.settle(orgId, period, costMinorUnits - reservedMinorUnits);
    }
    return deps.runs.record(orgId, {
      purposeId: purpose.id,
      promptVersion: String(purpose.prompt.version),
      model: model.id,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      costMinorUnits,
      durationMs: Math.max(0, deps.now().getTime() - startedAt),
      outcome,
    });
  };
  const fail = async (
    outcome: Exclude<AiRunOutcome, 'ok'>,
    details?: { issues?: FieldIssue[]; cause?: unknown },
  ): Promise<never> => {
    await finish(outcome);
    throw new AiGatewayError(outcome, purpose.id, details);
  };

  if (!deps.registry.has(purpose)) return fail('purpose_unregistered');
  if (await isDisabled(purpose.id, orgId, deps)) return fail('disabled');
  const provider = deps.provider;
  if (!provider) return fail('unavailable');
  if (purpose.subject === 'student') {
    // One student per call: the call names exactly one, and their consent is on record.
    if (options.studentId === undefined) return fail('input_invalid');
    const consented = await deps.hasAiConsent({
      orgId,
      studentId: options.studentId,
      purposeId: purpose.id,
    });
    if (!consented) return fail('consent_missing');
  }

  const parsedInput = purpose.input.safeParse(input);
  if (!parsedInput.success) {
    // Paths and reasons only: the values are personal data.
    const issues = parsedInput.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    return fail('input_invalid', { issues });
  }

  const attachmentCheck = checkAttachment(purpose, options.attachment);
  if (attachmentCheck !== 'ok') return fail(attachmentCheck);
  const attachment = options.attachment;

  const userMessage = buildUntrustedMessage(
    untrustedValues(purpose, parsedInput.data),
    randomBytes(BOUNDARY_BYTES).toString('hex'),
    { fileAttached: attachment !== undefined },
  );
  const attachmentTokens =
    attachment && purpose.attachment
      ? attachment.pages * purpose.attachment.tokensPerPageUpperBound
      : 0;
  if (
    promptTokenUpperBound(purpose.prompt.system, userMessage) + attachmentTokens >
    purpose.maxInputTokens
  ) {
    return fail('input_too_large');
  }

  const worstCase = worstCaseCost(purpose, model.price);
  const reserved = await deps.runs.reserve(
    orgId,
    period,
    worstCase,
    deps.config.monthlyBudgetMinorUnits,
  );
  if (!reserved) return fail('budget_exhausted');
  reservedMinorUnits = worstCase;

  const request: Omit<ModelRequest, 'signal'> = {
    model: model.id,
    system: purpose.prompt.system,
    userMessage,
    ...(attachment
      ? {
          attachment: {
            mediaType: attachment.mediaType,
            base64: Buffer.from(attachment.bytes).toString('base64'),
          },
        }
      : {}),
    maxOutputTokens: purpose.maxOutputTokens,
    effort: purpose.effort,
    outputJsonSchema: toProviderJsonSchema(purpose.output),
  };

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let response;
    try {
      response = await callWithTimeout(provider, request, purpose.timeoutMs);
    } catch (error) {
      assumedUsage.inputTokens += purpose.maxInputTokens;
      assumedUsage.outputTokens += purpose.maxOutputTokens;
      if (!(error instanceof ProviderError)) {
        // Not a provider failure but a fault in our code: record it and let it surface.
        await finish('provider_error');
        throw error;
      }
      return fail(error.failure === 'timeout' ? 'timeout' : 'provider_error', { cause: error });
    }
    usage.inputTokens += response.inputTokens;
    usage.outputTokens += response.outputTokens;

    if (response.stopReason === 'refusal') return fail('model_refused');
    const output = parseOutput(purpose, response.text);
    if (output === undefined) {
      if (attempt < MAX_ATTEMPTS) continue;
      return fail('output_invalid');
    }
    const wordingHit = findForbiddenWording(output.value, {
      verbatimPaths: purpose.verbatimOutputPaths ?? [],
    });
    if (wordingHit) return fail('wording_blocked');

    const aiRunId = await finish('ok');
    return {
      output: output.value,
      aiProduced: true,
      purposeId: purpose.id,
      promptVersion: String(purpose.prompt.version),
      model: model.id,
      aiRunId,
    };
  }
  return fail('output_invalid');
}

/** Why a purpose would be refused before any input is read. */
export type AiAvailability =
  | { available: true }
  | {
      available: false;
      reason: 'turned_off' | 'not_set_up' | 'switched_off' | 'consent_missing' | 'budget_used';
    };

/**
 * Whether a call of this purpose for this student would get past the checks
 * that do not depend on its input, so a screen can say so before anyone asks.
 * Reads the same switches, consent and budget as `runAi`, in the order a
 * person can act on them: the organisation's feature flag first.
 *
 * @param purpose - A registered purpose
 * @param deps - The gateway dependencies
 * @param options - The student the call would be about
 * @returns Available, or the first reason it is not
 * @throws TenantContextMissingError outside a tenant context
 */
export async function checkAiAvailability<TInput extends Partial<Record<string, string>>, TOutput>(
  purpose: AiPurpose<TInput, TOutput>,
  deps: AiGatewayDeps,
  options: { studentId?: string } = {},
): Promise<AiAvailability> {
  const orgId = requireOrgId(`ai.${purpose.id}.availability`);
  if (await deps.isKillSwitchOn(purpose.id, orgId))
    return { available: false, reason: 'turned_off' };
  if (!deps.provider) return { available: false, reason: 'not_set_up' };
  if (deps.config.disabledPurposes.has(purpose.id)) {
    return { available: false, reason: 'switched_off' };
  }
  if (purpose.subject === 'student') {
    const consented =
      options.studentId !== undefined &&
      (await deps.hasAiConsent({ orgId, studentId: options.studentId, purposeId: purpose.id }));
    if (!consented) return { available: false, reason: 'consent_missing' };
  }
  const model = deps.config.models[purpose.tier];
  const spent = await deps.runs.committedSpend(orgId, monthOf(deps.now()));
  if (spent + worstCaseCost(purpose, model.price) > deps.config.monthlyBudgetMinorUnits) {
    return { available: false, reason: 'budget_used' };
  }
  return { available: true };
}

async function isDisabled(purposeId: string, orgId: string, deps: AiGatewayDeps): Promise<boolean> {
  if (deps.config.disabledPurposes.has(purposeId)) return true;
  return deps.isKillSwitchOn(purposeId, orgId);
}

/**
 * A purpose that reads a file gets exactly one, of a type the provider reads,
 * within the purpose's size and page limits. Any other purpose gets none.
 */
function checkAttachment<TInput extends Partial<Record<string, string>>, TOutput>(
  purpose: AiPurpose<TInput, TOutput>,
  attachment: AiAttachment | undefined,
): 'ok' | 'input_invalid' | 'input_too_large' {
  const policy = purpose.attachment;
  if (!policy) return attachment === undefined ? 'ok' : 'input_invalid';
  if (!attachment) return 'input_invalid';
  if (!ATTACHMENT_MEDIA_TYPES.includes(attachment.mediaType)) return 'input_invalid';
  if (!Number.isInteger(attachment.pages) || attachment.pages < 1) return 'input_invalid';
  if (attachment.bytes.byteLength > policy.maxBytes || attachment.pages > policy.maxPages) {
    return 'input_too_large';
  }
  return 'ok';
}

function untrustedValues<TInput extends Partial<Record<string, string>>, TOutput>(
  purpose: AiPurpose<TInput, TOutput>,
  input: TInput,
): UntrustedValue[] {
  const values: UntrustedValue[] = [];
  for (const [field, policy] of Object.entries(purpose.fields)) {
    // Only declared fields are sent; strictObject has already refused unknown keys.
    const text = input[field];
    if (text !== undefined) values.push({ field, kind: policy.kind, text });
  }
  return values;
}

/**
 * Every token covers at least one UTF-8 byte, so bytes bound tokens from
 * above without calling the provider. It overestimates, which refuses some
 * inputs that would fit, never admits one that does not.
 */
function promptTokenUpperBound(system: string, userMessage: string): number {
  return Buffer.byteLength(system, 'utf8') + Buffer.byteLength(userMessage, 'utf8');
}

function worstCaseCost<TInput extends Partial<Record<string, string>>, TOutput>(
  purpose: AiPurpose<TInput, TOutput>,
  price: ModelPrice,
): number {
  return costInMinorUnits(price, {
    inputTokens: purpose.maxInputTokens * MAX_ATTEMPTS,
    outputTokens: purpose.maxOutputTokens * MAX_ATTEMPTS,
  });
}

/** The budget period: the UTC calendar month, `YYYY-MM`. */
function monthOf(moment: Date): string {
  return moment.toISOString().slice(0, 7);
}

async function callWithTimeout(
  provider: ModelProvider,
  request: Omit<ModelRequest, 'signal'>,
  timeoutMs: number,
): ReturnType<ModelProvider['complete']> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  // Raced as well as signalled, so a provider that ignores the signal still cannot hold the caller.
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new ProviderError('timeout', `The model call took longer than ${timeoutMs} ms`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      provider.complete({ ...request, signal: controller.signal }),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function parseOutput<TInput extends Partial<Record<string, string>>, TOutput>(
  purpose: AiPurpose<TInput, TOutput>,
  text: string,
): { value: TOutput } | undefined {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = purpose.output.safeParse(json);
  return parsed.success ? { value: parsed.data } : undefined;
}
