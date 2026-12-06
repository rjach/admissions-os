import { describe, expect, it } from 'vitest';
import { captureLogs } from '../test/log-capture';
import { findSyntheticData, SYNTHETIC } from '../test/synthetic';
import { scrubError } from './error-report';
import { createPostHogErrorSink, toPostHogFrame } from './posthog-errors';

const API_KEY = 'phc_synthetic_project_key';
const HOST = 'https://eu.i.posthog.com';

interface SentRequest {
  url: string;
  body: Record<string, unknown>;
}

function recordingFetch(status = 200) {
  const sent: SentRequest[] = [];
  const fetchFn: typeof fetch = (input, init) => {
    if (typeof input !== 'string' || typeof init?.body !== 'string') {
      throw new Error('The sink sends a string URL and a JSON string body');
    }
    sent.push({ url: input, body: JSON.parse(init.body) as Record<string, unknown> });
    return Promise.resolve(new Response('{"status":"Ok"}', { status }));
  };
  return { fetchFn, sent };
}

class SyntheticDriverError extends Error {
  readonly code = 'P2002';
  readonly meta = { value: SYNTHETIC.passportNumber };
}

describe('createPostHogErrorSink', () => {
  it('sends one $exception event with no message, no person profile and the fingerprint', async () => {
    const { fetchFn, sent } = recordingFetch();
    const logs = captureLogs('trace');
    const sink = createPostHogErrorSink({
      apiKey: API_KEY,
      host: HOST,
      fetch: fetchFn,
      logger: logs.logger,
    });
    const fault = scrubError(
      new SyntheticDriverError(`Unique failed on ${SYNTHETIC.passportNumber}`, {
        cause: new Error(SYNTHETIC.email),
      }),
    );

    await sink(fault, { route: '/students/:studentId' });

    expect(sent).toHaveLength(1);
    const [request] = sent;
    expect(request?.url).toBe('https://eu.i.posthog.com/i/v0/e/');
    expect(request?.body).toMatchObject({
      api_key: API_KEY,
      event: '$exception',
      distinct_id: 'admissions-os-api',
      properties: {
        $process_person_profile: false,
        $exception_fingerprint: fault.fingerprint,
        route: '/students/:studentId',
      },
    });
    const exceptions = (
      request?.body.properties as { $exception_list: { type: string; value: string }[] }
    ).$exception_list;
    expect(exceptions.map(({ type, value }) => ({ type, value }))).toEqual([
      { type: 'SyntheticDriverError', value: 'P2002' },
      { type: 'Error', value: 'Error' },
    ]);
    expect(findSyntheticData(JSON.stringify(sent))).toBeUndefined();
  });

  it('logs a warning with the status and never fails the caller when PostHog refuses', async () => {
    const { fetchFn } = recordingFetch(503);
    const logs = captureLogs('trace');
    const sink = createPostHogErrorSink({
      apiKey: API_KEY,
      host: HOST,
      fetch: fetchFn,
      logger: logs.logger,
    });

    await expect(sink(scrubError(new Error('x')), { route: 'unmatched' })).resolves.toBeUndefined();

    expect(logs.lines.join('\n')).toContain('error report not delivered');
    expect(logs.lines.join('\n')).toContain('503');
  });

  it('logs a warning when the network fails', async () => {
    const logs = captureLogs('trace');
    const failingFetch: typeof fetch = () => Promise.reject(new TypeError('fetch failed'));
    const sink = createPostHogErrorSink({
      apiKey: API_KEY,
      host: HOST,
      fetch: failingFetch,
      logger: logs.logger,
    });

    await expect(sink(scrubError(new Error('x')), { route: 'unmatched' })).resolves.toBeUndefined();
    expect(logs.lines.join('\n')).toContain('error report not delivered');
  });
});

describe('toPostHogFrame', () => {
  it('reads a named frame and marks our own code as in-app', () => {
    expect(toPostHogFrame('at handler (/app/apps/api/dist/server.js:10:5)')).toEqual({
      platform: 'custom',
      lang: 'javascript',
      function: 'handler',
      filename: 'apps/api/dist/server.js',
      lineno: 10,
      colno: 5,
      in_app: true,
    });
  });

  it('reads an anonymous frame inside a dependency', () => {
    expect(
      toPostHogFrame(
        'at /app/node_modules/.pnpm/fastify@5.0.0/node_modules/fastify/lib/route.js:3:7',
      ),
    ).toEqual({
      platform: 'custom',
      lang: 'javascript',
      function: '<anonymous>',
      filename: 'node_modules/.pnpm/fastify@5.0.0/node_modules/fastify/lib/route.js',
      lineno: 3,
      colno: 7,
      in_app: false,
    });
  });

  it('keeps a node: frame as it is', () => {
    expect(
      toPostHogFrame(
        'at process.processTicksAndRejections (node:internal/process/task_queues:105:5)',
      ),
    ).toMatchObject({
      function: 'process.processTicksAndRejections',
      filename: 'node:internal/process/task_queues',
      in_app: false,
    });
  });
});
