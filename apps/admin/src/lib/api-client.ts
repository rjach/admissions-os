import { ApiErrorBodySchema, type ErrorCode, type FieldIssue } from '@aos/shared';
import type * as z from 'zod/mini';

const API_BASE_PATH = '/api';
const HTTP_NO_CONTENT = 204;

/** A failed API call. Screens switch on `code`; they never read message text to decide. */
export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  /** Quote this to support. It finds the request in the server logs. */
  readonly requestId: string | undefined;
  readonly issues: FieldIssue[] | undefined;

  constructor(details: {
    code: ErrorCode;
    message: string;
    status: number;
    requestId?: string;
    issues?: FieldIssue[];
  }) {
    super(details.message);
    this.name = 'ApiError';
    this.code = details.code;
    this.status = details.status;
    this.requestId = details.requestId;
    this.issues = details.issues;
  }
}

interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Pass the signal TanStack Query provides, so leaving a screen cancels its requests. */
  signal?: AbortSignal;
}

async function toApiError(response: Response): Promise<ApiError> {
  const parsed = ApiErrorBodySchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    // A proxy or an outage answered instead of the API, so there is no error body to read.
    return new ApiError({
      code: 'internal',
      message: 'Something went wrong',
      status: response.status,
    });
  }
  const { code, message, requestId, issues } = parsed.data.error;
  return new ApiError({
    code,
    message,
    requestId,
    status: response.status,
    ...(issues ? { issues } : {}),
  });
}

/**
 * Calls the API and checks the response against a schema. This is the only
 * place the web app calls `fetch`.
 *
 * The session travels in an HttpOnly cookie that the browser attaches itself,
 * so no token is ever held in JavaScript or browser storage.
 *
 * @param path - Path under /api, for example `/students`
 * @param schema - Schema of the expected response
 * @param options - Method, JSON body and abort signal
 * @returns The validated response
 * @throws ApiError when the API refuses the request or cannot be reached
 */
export async function apiRequest<TResponse>(
  path: string,
  schema: z.ZodMiniType<TResponse>,
  options: ApiRequestOptions = {},
): Promise<TResponse> {
  const hasBody = options.body !== undefined;
  const response = await fetch(`${API_BASE_PATH}${path}`, {
    method: options.method ?? 'GET',
    credentials: 'same-origin',
    headers: hasBody ? { 'content-type': 'application/json' } : {},
    ...(hasBody ? { body: JSON.stringify(options.body) } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (!response.ok) throw await toApiError(response);
  const payload: unknown = response.status === HTTP_NO_CONTENT ? undefined : await response.json();
  return schema.parse(payload);
}
