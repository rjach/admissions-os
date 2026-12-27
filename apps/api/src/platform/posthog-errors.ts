import type { FastifyBaseLogger } from 'fastify';
import type { ErrorContext, ErrorSink, ScrubbedError } from './error-report';

/*
  Sends scrubbed error reports to PostHog error tracking with a plain POST to
  its capture endpoint (https://posthog.com/docs/api/capture, read 6 December 2026).
  Only the scrubbed report leaves the server: class, known code, frames and
  fingerprint. No message, no property, no person profile.
*/

const CAPTURE_PATH = '/i/v0/e/';
const EXCEPTION_EVENT = '$exception';
/** One fixed ID for the server, so PostHog never links an error to a person. */
const SERVER_DISTINCT_ID = 'admissions-os-api';
const DELIVERY_TIMEOUT_MS = 3000;
/** Where a deployed path stops being about the machine and starts being about the code. */
const PATH_ROOTS = ['node_modules/', 'apps/', 'packages/'];
const DEPENDENCY_PATH = 'node_modules/';
const NODE_PREFIX = 'node:';
const ANONYMOUS = '<anonymous>';

const NAMED_FRAME = /^at (.+) \((.+):(\d+):(\d+)\)$/;
const ANONYMOUS_FRAME = /^at (.+):(\d+):(\d+)$/;

export interface PostHogFrame {
  platform: 'custom';
  lang: 'javascript';
  function: string;
  filename: string;
  lineno: number;
  colno: number;
  in_app: boolean;
}

interface PostHogSinkOptions {
  apiKey: string;
  host: string;
  fetch: typeof fetch;
  logger: FastifyBaseLogger;
}

/** Drops the machine-specific part of a path, so a frame names the code and not the server. */
function codePath(location: string): string {
  if (location.startsWith(NODE_PREFIX)) return location;
  const withoutScheme = location.replace(/^file:\/\//, '');
  const starts = PATH_ROOTS.map((root) => withoutScheme.indexOf(root)).filter(
    (index) => index >= 0,
  );
  return starts.length > 0
    ? withoutScheme.slice(Math.min(...starts))
    : (withoutScheme.split('/').pop() ?? ANONYMOUS);
}

/**
 * Turns one scrubbed stack frame into PostHog's frame shape.
 *
 * @param frame - A frame from `scrubError`, such as `at handler (/app/apps/api/dist/server.js:10:5)`
 * @returns The frame for `$exception_list`, or undefined when the line is not a frame
 */
export function toPostHogFrame(frame: string): PostHogFrame | undefined {
  const named = NAMED_FRAME.exec(frame);
  const anonymous = named ? null : ANONYMOUS_FRAME.exec(frame);
  const [fn, location, line, column] = named
    ? [named[1], named[2], named[3], named[4]]
    : [ANONYMOUS, anonymous?.[1], anonymous?.[2], anonymous?.[3]];
  if (!fn || !location || !line || !column) return undefined;

  const filename = codePath(location);
  return {
    platform: 'custom',
    lang: 'javascript',
    function: fn,
    filename,
    lineno: Number(line),
    colno: Number(column),
    in_app: !filename.startsWith(NODE_PREFIX) && !filename.includes(DEPENDENCY_PATH),
  };
}

function exceptionList(fault: ScrubbedError): unknown[] {
  const chain: ScrubbedError[] = [];
  for (let current: ScrubbedError | undefined = fault; current; current = current.causes?.[0]) {
    chain.push(current);
  }
  return chain.map((error) => ({
    type: error.kind,
    // PostHog shows `value` as the message. The message is never sent, so the code stands in.
    value: error.code ?? error.kind,
    mechanism: { handled: false, synthetic: false },
    stacktrace: {
      type: 'raw',
      frames: error.frames.map(toPostHogFrame).filter((frame) => frame !== undefined),
    },
  }));
}

/**
 * Creates a sink that forwards scrubbed reports to PostHog. Delivery is best
 * effort: a failure is logged as a warning and never reaches the caller.
 *
 * @param options - Project API key, PostHog host, fetch, and the logger for delivery failures
 * @returns The sink to pass to `createErrorReporter`
 */
export function createPostHogErrorSink(options: PostHogSinkOptions): ErrorSink {
  const url = new URL(CAPTURE_PATH, options.host).toString();

  return async (fault: ScrubbedError, context: ErrorContext): Promise<void> => {
    const body = {
      api_key: options.apiKey, //	Identifies your PostHog project for ingestion
      event: EXCEPTION_EVENT, // 	$exception, identifies an error event
      distinct_id: SERVER_DISTINCT_ID, // 	Identifies the user (or server) that caused the event
      timestamp: new Date().toISOString(), // 		When the report was created
      properties: {
        $process_person_profile: false, // 	Prevents PostHog from linking the error to a person profile
        $exception_fingerprint: fault.fingerprint, // 	Used to group errors into the same issue in PostHog
        $exception_list: exceptionList(fault), // 	An array of errors in the causal chain, with stack frames
        route: context.route, // 	The route where the error occurred, for filtering and grouping
      },
    };
    try {
      const response = await options.fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
      });
      if (!response.ok) {
        options.logger.warn({ status: response.status }, 'error report not delivered');
      }
    } catch {
      options.logger.warn({}, 'error report not delivered');
    }
  };
}
