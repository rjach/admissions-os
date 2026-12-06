import { type z } from 'zod';
import { type UntrustedKind } from './untrusted';

/** Data classes from .claude/rules/personal-data.md. `secret` never reaches a model. */
export type DataClass = 'public' | 'internal' | 'personal' | 'sensitive';
export type ModelTier = 'fast' | 'strong';
export type Effort = 'low' | 'medium' | 'high';

/** A versioned prompt. Lives in modules/ai/prompts as `<id>.v<version>.ts`. */
export interface AiPrompt {
  id: string;
  version: number;
  /** Who answers for this prompt's behaviour. */
  owner: string;
  /** Role, task, untrusted-data boundary, output schema and refusals. */
  system: string;
}

/** How one input field is sent to the model. Every field is untrusted text. */
export interface InputFieldPolicy {
  kind: UntrustedKind;
  dataClass: DataClass;
}

type InputShape = Partial<Record<string, string>>;

/** File types a model can read, as the provider names them. */
export const ATTACHMENT_MEDIA_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export type AttachmentMediaType = (typeof ATTACHMENT_MEDIA_TYPES)[number];

/**
 * A purpose that reads one stored file. The file is untrusted data like any
 * text field: the prompt says so and the user turn says so again.
 */
export interface AttachmentPolicy {
  dataClass: DataClass;
  maxBytes: number;
  maxPages: number;
  /**
   * An upper bound on the prompt tokens one page can cost, image and text
   * together, so the size check can refuse before the call.
   */
  tokensPerPageUpperBound: number;
}

/**
 * Whose data a purpose sends. `student`: the call names one student, and the
 * gateway refuses it unless that student's consent to AI processing and to
 * sending data abroad is recorded (`.claude/rules/personal-data.md`).
 */
export type PurposeSubject = 'student' | 'none';

/**
 * Everything the gateway needs to know about one use of a model. A purpose
 * is code, reviewed like code; the gateway refuses any purpose not in its registry.
 */
export interface AiPurpose<TInput extends InputShape, TOutput> {
  /** Stable ID, recorded on every AiRun, for example `rules.refusal_probe`. */
  id: string;
  description: string;
  allowedDataClasses: readonly DataClass[];
  subject: PurposeSubject;
  /** Present when the purpose reads one stored file. */
  attachment?: AttachmentPolicy;
  tier: ModelTier;
  effort: Effort;
  prompt: AiPrompt;
  input: z.ZodType<TInput>;
  /** Field order is the order the values appear in the prompt. */
  fields: { readonly [Key in keyof TInput]-?: InputFieldPolicy };
  output: z.ZodType<TOutput>;
  /**
   * Output paths that hold values copied verbatim from a document (dotted, `*` for
   * any key or index). The wording filter skips them; every other string is prose and filtered.
   */
  verbatimOutputPaths?: readonly string[];
  /** Upper bound on prompt tokens, checked before the call. */
  maxInputTokens: number;
  maxOutputTokens: number;
  timeoutMs: number;
  /** For evaluation: whether an answer is this purpose's way of declining. */
  isDeclined?: (output: TOutput) => boolean;
}

/** A purpose with its types erased, for the registry. */
export interface RegisteredPurpose {
  readonly id: string;
}

const PURPOSE_ID_PATTERN = /^[a-z]+(?:\.[a-z_]+)+$/;

/**
 * Checks a purpose definition at start-up, so a mistake fails the build
 * instead of a request.
 *
 * @param purpose - The definition
 * @returns The same definition
 * @throws Error when the ID is malformed, a limit is not a positive integer, or a field's or the attachment's data class is not allowed
 */
export function definePurpose<TInput extends InputShape, TOutput>(
  purpose: AiPurpose<TInput, TOutput>,
): AiPurpose<TInput, TOutput> {
  if (!PURPOSE_ID_PATTERN.test(purpose.id)) {
    throw new Error(`AI purpose id "${purpose.id}" must look like area.name`);
  }
  for (const limit of ['maxInputTokens', 'maxOutputTokens', 'timeoutMs'] as const) {
    if (!Number.isInteger(purpose[limit]) || purpose[limit] <= 0) {
      throw new Error(`AI purpose ${purpose.id}: ${limit} must be a positive integer`);
    }
  }
  const fieldPolicies: { dataClass: DataClass }[] = Object.values(purpose.fields);
  if (purpose.attachment) {
    for (const limit of ['maxBytes', 'maxPages', 'tokensPerPageUpperBound'] as const) {
      if (!Number.isInteger(purpose.attachment[limit]) || purpose.attachment[limit] <= 0) {
        throw new Error(`AI purpose ${purpose.id}: attachment ${limit} must be a positive integer`);
      }
    }
    fieldPolicies.push(purpose.attachment);
  }
  for (const policy of fieldPolicies) {
    if (!purpose.allowedDataClasses.includes(policy.dataClass)) {
      throw new Error(
        `AI purpose ${purpose.id}: a field of class ${policy.dataClass} is not in its allowed data classes`,
      );
    }
  }
  return purpose;
}

/** The purposes the gateway accepts. Anything else is refused. */
export interface PurposeRegistry {
  has(purpose: RegisteredPurpose): boolean;
  ids(): readonly string[];
}

/**
 * Builds the registry from a fixed list.
 *
 * @param purposes - Every purpose the application may run
 * @returns A registry that accepts exactly these definitions
 * @throws Error when two purposes share an ID
 */
export function createPurposeRegistry(purposes: readonly RegisteredPurpose[]): PurposeRegistry {
  const byId = new Map<string, RegisteredPurpose>();
  for (const purpose of purposes) {
    if (byId.has(purpose.id)) throw new Error(`AI purpose ${purpose.id} is registered twice`);
    byId.set(purpose.id, purpose);
  }
  return {
    // Compared by identity, so a look-alike definition with a registered ID is still refused.
    has: (purpose) => byId.get(purpose.id) === purpose,
    ids: () => [...byId.keys()],
  };
}
