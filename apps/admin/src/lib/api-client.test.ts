import { afterEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod/mini';
import { ApiError, apiRequest } from './api-client';

const BranchSchema = z.object({ id: z.string(), name: z.string() });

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
    mockFetch(200, { id: '1', name: 'Main' });
    await expect(apiRequest('/branches/1', BranchSchema)).resolves.toEqual({
      id: '1',
      name: 'Main',
    });
  });

  it('calls the same-origin API path with cookies', async () => {
    const fetchMock = mockFetch(200, { id: '1', name: 'Main' });
    await apiRequest('/branches/1', BranchSchema);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/branches/1',
      expect.objectContaining({ method: 'GET', credentials: 'same-origin' }),
    );
  });

  it('sends a JSON body', async () => {
    const fetchMock = mockFetch(200, { id: '1', name: 'Main' });
    await apiRequest('/branches', BranchSchema, { method: 'POST', body: { name: 'Main' } });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/branches',
      expect.objectContaining({
        body: JSON.stringify({ name: 'Main' }),
        headers: { 'content-type': 'application/json' },
      }),
    );
  });

  it('rejects a response that does not match the schema', async () => {
    mockFetch(200, { id: 1 });
    await expect(apiRequest('/branches/1', BranchSchema)).rejects.toThrow();
  });

  it('turns an API error body into an ApiError with its code', async () => {
    mockFetch(403, { error: { code: 'forbidden', message: 'No permission', requestId: 'req-1' } });
    const error: unknown = await apiRequest('/branches', BranchSchema).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'forbidden', status: 403, requestId: 'req-1' });
  });

  it('keeps field issues on a validation error', async () => {
    const issues = [{ path: 'body.name', message: 'Too short' }];
    mockFetch(400, {
      error: { code: 'invalid_input', message: 'Not valid', requestId: 'r', issues },
    });
    const error: unknown = await apiRequest('/branches', BranchSchema).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'invalid_input', issues });
  });

  it('reports an unreadable error response as internal', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 })),
    );
    const error: unknown = await apiRequest('/branches', BranchSchema).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'internal', status: 502 });
  });
});
