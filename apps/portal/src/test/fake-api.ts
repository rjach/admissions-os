import type { ErrorCode } from '@aos/shared';
import { vi } from 'vitest';

/*
  A fake API at the network boundary: `fetch` is replaced, and everything
  above it (apiRequest, schemas, queries, routes) runs for real.
*/

interface Reply {
  status: number;
  body?: unknown;
}
type Responder = Reply | ((body: unknown) => Reply) | 'never';

export interface ApiCall {
  method: string;
  path: string;
  search: string;
  body: unknown;
}

/** Server text that a screen must never show: screens switch on the code. */
export const RAW_SERVER_MESSAGE = 'raw server message';

export function ok(body: unknown): Reply {
  return { status: 200, body };
}

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  invalid_input: 400,
  conflict: 409,
  rate_limited: 429,
  storage_not_configured: 503,
  ai_unavailable: 503,
  ai_output_rejected: 502,
  unavailable: 503,
  whatsapp_window_closed: 409,
  whatsapp_opt_in_missing: 409,
  whatsapp_not_linked_to_student: 409,
  portal_account_missing: 409,
  ai_consent_missing: 409,
  organisation_suspended: 403,
  support_read_only: 403,
  email_domain_not_allowed: 409,
  platform_invoicing_not_approved: 503,
  member_session_active: 409,
  support_session_ended: 401,
  internal: 500,
};

export function apiError(code: ErrorCode, issues?: { path: string; message: string }[]): Reply {
  return {
    status: STATUS_BY_CODE[code],
    body: {
      error: {
        code,
        message: RAW_SERVER_MESSAGE,
        requestId: 'req-test',
        ...(issues ? { issues } : {}),
      },
    },
  };
}

/**
 * Replaces `fetch` with a table of answers keyed by "METHOD /path".
 * An unlisted request answers not_found. 'never' leaves the request pending.
 *
 * @returns Every call made, in order, and a way to change an answer mid-test
 */
export function fakeApi(routes: Record<string, Responder>) {
  const calls: ApiCall[] = [];
  const fetchMock = vi.fn((url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    // Matched without the query string; `search` keeps it for assertions.
    const [path = '', search = ''] = url.replace(/^\/api/, '').split('?');
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, search, body });
    const responder = routes[`${method} ${path}`] ?? apiError('not_found');
    if (responder === 'never') return new Promise<Response>(() => undefined);
    const reply = typeof responder === 'function' ? responder(body) : responder;
    return Promise.resolve(
      new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
        status: reply.status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return {
    calls,
    answer(key: string, responder: Responder) {
      routes[key] = responder;
    },
    callsTo(key: string) {
      return calls.filter((call) => `${call.method} ${call.path}` === key);
    },
  };
}
