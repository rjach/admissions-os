import { afterEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod/mini';
import { ApiError, apiRequest } from './api-client';

const RecordSchema = z.object({ id: z.string(), name: z.string() });

function mockFetch(status: number, body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue(
    new Response(body === undefined ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('apiRequest', () => {
  it('returns the validated response', async () => {
    mockFetch(200, { id: '1', name: 'Synthetic' });
    await expect(apiRequest('/portal/records/1', RecordSchema)).resolves.toEqual({
      id: '1',
      name: 'Synthetic',
    });
  });

  it('calls the same-origin API path with cookies', async () => {
    const fetchMock = mockFetch(200, { id: '1', name: 'Synthetic' });
    await apiRequest('/portal/records/1', RecordSchema);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/portal/records/1',
      expect.objectContaining({ method: 'GET', credentials: 'same-origin' }),
    );
  });

  it('sends a JSON body', async () => {
    const fetchMock = mockFetch(200, { id: '1', name: 'Synthetic' });
    await apiRequest('/portal/records', RecordSchema, {
      method: 'POST',
      body: { name: 'Synthetic' },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/portal/records',
      expect.objectContaining({
        body: JSON.stringify({ name: 'Synthetic' }),
        headers: { 'content-type': 'application/json' },
      }),
    );
  });

  it('rejects a response that does not match the schema', async () => {
    mockFetch(200, { id: 1 });
    await expect(apiRequest('/portal/records/1', RecordSchema)).rejects.toThrow();
  });

  it('turns an API error body into an ApiError with its code', async () => {
    mockFetch(403, { error: { code: 'forbidden', message: 'No permission', requestId: 'req-1' } });
    const error: unknown = await apiRequest('/portal/records', RecordSchema).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'forbidden', status: 403, requestId: 'req-1' });
  });

  it('keeps field issues on a validation error', async () => {
    const issues = [{ path: 'body.name', message: 'Too short' }];
    mockFetch(400, {
      error: { code: 'invalid_input', message: 'Not valid', requestId: 'r', issues },
    });
    const error: unknown = await apiRequest('/portal/records', RecordSchema).catch(
      (e: unknown) => e,
    );
    expect(error).toMatchObject({ code: 'invalid_input', issues });
  });

  it('reports an unreadable error response as internal', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 })),
    );
    const error: unknown = await apiRequest('/portal/records', RecordSchema).catch(
      (e: unknown) => e,
    );
    expect(error).toMatchObject({ code: 'internal', status: 502 });
  });

  it.each([
    ['unauthenticated', 401],
    ['not_found', 404],
    ['conflict', 409],
    ['rate_limited', 429],
    ['unavailable', 503],
  ] as const)('keeps the %s code so a page can answer it', async (code, status) => {
    mockFetch(status, { error: { code, message: 'Synthetic message', requestId: 'req-2' } });
    const error: unknown = await apiRequest('/portal/records', RecordSchema).catch(
      (e: unknown) => e,
    );
    expect(error).toMatchObject({ code, status });
  });

  it('passes the abort signal, so leaving a page cancels its request', async () => {
    const fetchMock = mockFetch(200, { id: '1', name: 'Synthetic' });
    const controller = new AbortController();
    await apiRequest('/portal/records', RecordSchema, { signal: controller.signal });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/portal/records',
      expect.objectContaining({ signal: controller.signal }),
    );
  });

  it('rejects with the abort when the request is cancelled', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new DOMException('The operation was aborted', 'AbortError')),
    );
    const error: unknown = await apiRequest('/portal/records', RecordSchema).catch(
      (e: unknown) => e,
    );
    expect(error).toMatchObject({ name: 'AbortError' });
  });
});
