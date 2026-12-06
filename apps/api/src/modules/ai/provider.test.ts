import { describe, expect, it, vi } from 'vitest';
import { createAnthropicProvider, ProviderError, type ModelRequest } from './provider';

const SYNTHETIC_KEY = 'synthetic-api-key-000';

function request(overrides: Partial<ModelRequest> = {}): ModelRequest {
  return {
    model: 'claude-haiku-5-5',
    system: 'system text',
    userMessage: 'user text',
    maxOutputTokens: 512,
    effort: 'low',
    outputJsonSchema: { type: 'object', properties: {}, additionalProperties: false },
    signal: new AbortController().signal,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const okBody = {
  id: 'msg_synthetic',
  type: 'message',
  model: 'claude-haiku-5-5',
  stop_reason: 'end_turn',
  content: [
    { type: 'thinking', thinking: '' },
    { type: 'text', text: '{"a":' },
    { type: 'text', text: '1}' },
  ],
  usage: { input_tokens: 120, output_tokens: 30, cache_read_input_tokens: null },
};

async function failureOf(promise: Promise<unknown>): Promise<ProviderError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ProviderError) return error;
    throw error;
  }
  throw new Error('expected the call to fail');
}

describe('createAnthropicProvider', () => {
  it('posts one Messages API request with structured output', async () => {
    const fetchFake = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(okBody));
    const provider = createAnthropicProvider({ apiKey: SYNTHETIC_KEY, fetch: fetchFake });

    await provider.complete(request());

    const [url, init] = fetchFake.mock.calls[0] ?? [];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      'content-type': 'application/json',
      'x-api-key': SYNTHETIC_KEY,
      'anthropic-version': '2026-10-21',
    });
    expect(JSON.parse(init?.body as string)).toEqual({
      model: 'claude-haiku-5-5',
      max_tokens: 512,
      system: 'system text',
      messages: [{ role: 'user', content: 'user text' }],
      output_config: {
        effort: 'low',
        format: {
          type: 'json_schema',
          schema: { type: 'object', properties: {}, additionalProperties: false },
        },
      },
    });
  });

  it.each([
    ['application/pdf', 'document'],
    ['image/jpeg', 'image'],
    ['image/png', 'image'],
  ] as const)('sends a %s file as a %s block before the text', async (mediaType, blockType) => {
    const fetchFake = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(okBody));
    const provider = createAnthropicProvider({ apiKey: SYNTHETIC_KEY, fetch: fetchFake });

    await provider.complete(request({ attachment: { mediaType, base64: 'c3ludGhldGlj' } }));

    const body = JSON.parse(fetchFake.mock.calls[0]?.[1]?.body as string) as {
      messages: unknown[];
    };
    expect(body.messages).toEqual([
      {
        role: 'user',
        content: [
          {
            type: blockType,
            source: { type: 'base64', media_type: mediaType, data: 'c3ludGhldGlj' },
          },
          { type: 'text', text: 'user text' },
        ],
      },
    ]);
  });

  it('uses another base URL when given one', async () => {
    const fetchFake = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(okBody));
    const provider = createAnthropicProvider({
      apiKey: SYNTHETIC_KEY,
      fetch: fetchFake,
      baseUrl: 'http://127.0.0.1:9999',
    });
    await provider.complete(request());
    expect(fetchFake.mock.calls[0]?.[0]).toBe('http://127.0.0.1:9999/v1/messages');
  });

  it('joins the text blocks, skips thinking blocks and reads usage', async () => {
    const provider = createAnthropicProvider({
      apiKey: SYNTHETIC_KEY,
      fetch: vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(okBody)),
    });
    expect(await provider.complete(request())).toEqual({
      text: '{"a":1}',
      stopReason: 'end_turn',
      inputTokens: 120,
      outputTokens: 30,
    });
  });

  it.each([
    [529, 'unavailable'],
    [429, 'unavailable'],
    [500, 'unavailable'],
    [400, 'rejected'],
    [401, 'rejected'],
    [404, 'rejected'],
  ])('maps HTTP %i to %s without reading the body', async (status, failure) => {
    const body = { type: 'error', error: { type: 'x', message: 'echo of SYNTHETIC-PASSPORT-000' } };
    const provider = createAnthropicProvider({
      apiKey: SYNTHETIC_KEY,
      fetch: vi
        .fn<typeof fetch>()
        .mockResolvedValue(jsonResponse(body, status, { 'request-id': 'req_synthetic' })),
    });
    const error = await failureOf(provider.complete(request()));
    expect(error.failure).toBe(failure);
    expect(error.status).toBe(status);
    expect(error.message).toBe(`The model provider answered ${status} (request req_synthetic)`);
  });

  it('reports an aborted call as a timeout', async () => {
    const controller = new AbortController();
    controller.abort();
    const provider = createAnthropicProvider({
      apiKey: SYNTHETIC_KEY,
      fetch: vi.fn<typeof fetch>().mockRejectedValue(new DOMException('aborted', 'AbortError')),
    });
    const error = await failureOf(provider.complete(request({ signal: controller.signal })));
    expect(error.failure).toBe('timeout');
  });

  it('reports a network failure as unavailable, without the key', async () => {
    const provider = createAnthropicProvider({
      apiKey: SYNTHETIC_KEY,
      fetch: vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed')),
    });
    const error = await failureOf(provider.complete(request()));
    expect(error.failure).toBe('unavailable');
    expect(error.message).not.toContain(SYNTHETIC_KEY);
  });

  it('rejects a response of an unknown shape', async () => {
    const provider = createAnthropicProvider({
      apiKey: SYNTHETIC_KEY,
      fetch: vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ content: 'nope' })),
    });
    const error = await failureOf(provider.complete(request()));
    expect(error.failure).toBe('rejected');
  });
});
