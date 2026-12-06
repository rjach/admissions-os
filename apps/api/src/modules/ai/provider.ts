import { z } from 'zod';
import { type AttachmentMediaType, type Effort } from './purpose';

/** One request to a model. The gateway builds it; nothing else does. */
export interface ModelRequest {
  model: string;
  system: string;
  userMessage: string;
  /** One file the model reads, sent before the text of the user turn. */
  attachment?: { mediaType: AttachmentMediaType; base64: string };
  maxOutputTokens: number;
  effort: Effort;
  /** The response must be one JSON object matching this schema. */
  outputJsonSchema: Record<string, unknown>;
  signal: AbortSignal;
}

export interface ModelResponse {
  /** The text blocks of the answer, joined. Empty when the model wrote none. */
  text: string;
  /** `end_turn`, `max_tokens`, `refusal` and so on, as the provider reports it. */
  stopReason: string;
  inputTokens: number;
  outputTokens: number;
}

/** The only thing the gateway needs from a model provider. Tests use a fake. */
export interface ModelProvider {
  complete(request: ModelRequest): Promise<ModelResponse>;
}

export type ProviderFailure = 'timeout' | 'unavailable' | 'rejected';

/** A provider call that did not produce an answer. Never carries content or the key. */
export class ProviderError extends Error {
  readonly failure: ProviderFailure;
  readonly status: number | undefined;

  constructor(failure: ProviderFailure, message: string, status?: number) {
    super(message);
    this.name = 'ProviderError';
    this.failure = failure;
    this.status = status;
  }
}

// Source for everything below: claude-api skill, curl/examples.md ("Required Headers"),
// shared/tool-use-concepts.md ("Structured Outputs") and shared/error-codes.md, read 6 December 2026.
const DEFAULT_BASE_URL = 'https://api.anthropic.com';
const MESSAGES_PATH = '/v1/messages';
const API_VERSION = '2026-10-21';
// 429 rate or spend limit, 5xx and 529 overloaded: the provider may answer later.
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504, 529]);

const TokenCountSchema = z.number().int().nonnegative();

const MessagesResponseSchema = z.object({
  stop_reason: z.string().nullable(),
  content: z.array(z.looseObject({ type: z.string(), text: z.string().optional() })),
  usage: z.object({
    input_tokens: TokenCountSchema,
    output_tokens: TokenCountSchema,
    cache_creation_input_tokens: TokenCountSchema.nullish(),
    cache_read_input_tokens: TokenCountSchema.nullish(),
  }),
});

export interface AnthropicProviderOptions {
  apiKey: string;
  fetch: typeof fetch;
  baseUrl?: string;
}

/**
 * The Claude Messages API through `fetch`. No SDK: one endpoint is all the
 * gateway needs, and no SDK is on the dependency allowlist.
 *
 * Provider errors are not retried here. AI is never on a deadline's critical
 * path, so a failure goes straight back to the caller, who does the step by hand.
 *
 * @param options - API key, the fetch to use, and optionally another base URL
 * @returns A provider for the gateway
 */
export function createAnthropicProvider(options: AnthropicProviderOptions): ModelProvider {
  const url = `${options.baseUrl ?? DEFAULT_BASE_URL}${MESSAGES_PATH}`;
  return {
    async complete(request) {
      const response = await send(options, url, request);
      if (!response.ok) throw statusError(response);
      return parseResponse(await readJson(response));
    },
  };
}

async function send(
  options: AnthropicProviderOptions,
  url: string,
  request: ModelRequest,
): Promise<Response> {
  try {
    return await options.fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': options.apiKey,
        'anthropic-version': API_VERSION,
      },
      body: JSON.stringify(requestBody(request)),
      signal: request.signal,
    });
  } catch (error) {
    if (request.signal.aborted) throw new ProviderError('timeout', 'The model call timed out');
    throw new ProviderError(
      'unavailable',
      `The model provider could not be reached (${errorName(error)})`,
    );
  }
}

// A PDF is a `document` block and an image an `image` block, each with a base64 source.
// Source: claude-api skill, typescript/claude-api/README.md ("Base64") and files-api.md
// ("PDF / Text Document"), read 6 December 2026.
const PDF_MEDIA_TYPE: AttachmentMediaType = 'application/pdf';

function userContent(request: ModelRequest): string | Record<string, unknown>[] {
  const attachment = request.attachment;
  if (!attachment) return request.userMessage;
  const source = { type: 'base64', media_type: attachment.mediaType, data: attachment.base64 };
  const fileBlock =
    attachment.mediaType === PDF_MEDIA_TYPE
      ? { type: 'document', source }
      : { type: 'image', source };
  return [fileBlock, { type: 'text', text: request.userMessage }];
}

function requestBody(request: ModelRequest): Record<string, unknown> {
  // Thinking is left at the model's default (adaptive where supported); effort sets its depth.
  return {
    model: request.model,
    max_tokens: request.maxOutputTokens,
    system: request.system,
    messages: [{ role: 'user', content: userContent(request) }],
    output_config: {
      effort: request.effort,
      format: { type: 'json_schema', schema: request.outputJsonSchema },
    },
  };
}

function statusError(response: Response): ProviderError {
  const requestId = response.headers.get('request-id') ?? 'none';
  const failure = RETRYABLE_STATUSES.has(response.status) ? 'unavailable' : 'rejected';
  // The body is not read: it can echo parts of the request.
  return new ProviderError(
    failure,
    `The model provider answered ${response.status} (request ${requestId})`,
    response.status,
  );
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new ProviderError('rejected', 'The model provider sent a body that is not JSON');
  }
}

function parseResponse(body: unknown): ModelResponse {
  const parsed = MessagesResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new ProviderError('rejected', 'The model provider sent a response of an unknown shape');
  }
  const { content, usage, stop_reason } = parsed.data;
  return {
    text: content
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join(''),
    stopReason: stop_reason ?? 'unknown',
    // The gateway sends no cache_control, so these are zero today. If caching is added,
    // cache writes cost more than the input rate and pricing.ts must learn that rate.
    inputTokens:
      usage.input_tokens +
      (usage.cache_creation_input_tokens ?? 0) +
      (usage.cache_read_input_tokens ?? 0),
    outputTokens: usage.output_tokens,
  };
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'unknown error';
}
