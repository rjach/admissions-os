import { createHash } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';

/*
  An unexpected error can carry anything: a driver error quotes the value that
  broke a unique index, a careless message names a passport number, a cause
  repeats both. So an error is never logged as it is. It is reduced to what
  identifies the bug (its class, a known error code and its stack frames) and
  every message and property is dropped.

  The redacting logger always receives the report. PostHog error tracking
  receives the same scrubbed report when it is configured (posthog-errors.ts),
  never the error itself.
*/

const MAX_FRAMES = 12;
const MAX_CAUSES = 3;
const FINGERPRINT_LENGTH = 16;
const GENERIC_KIND = 'Error';

/** Codes that name a failure and cannot hold a value: Prisma, Node and Fastify formats. */
const KNOWN_CODE_FORMATS = [/^P\d{4}$/, /^ERR_[A-Z0-9_]+$/, /^E[A-Z]{3,}$/, /^FST_[A-Z0-9_]+$/];
const SAFE_KIND = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
/**
 * A V8 stack frame: `at name (location:line:column)` or `at location:line:column`.
 * Lines of a multi-line message that only look like frames fail this match.
 */
const STACK_FRAME = /^\s+at (?:[\w$.<>[\] ]+ \()?(?:node:|file:\/\/|\/)[^\s()]+:\d+:\d+\)?$/;
const CODE_FRAME = /(?:\/|\\)(?:apps|packages|node_modules)(?:\/|\\)|node:/;

export interface ScrubbedError {
  kind: string;
  code?: string;
  frames: string[];
  fingerprint: string;
  causes?: ScrubbedError[];
}

export interface ErrorContext {
  /** The matched route pattern, never the path a client sent. */
  route: string;
}

function kindOf(error: unknown): string {
  if (!(error instanceof Error)) return GENERIC_KIND;
  const candidates = [error.constructor.name, error.name];
  return candidates.find((name) => SAFE_KIND.test(name) && name !== GENERIC_KIND) ?? GENERIC_KIND;
}

function knownCodeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  const { code } = error;
  if (typeof code !== 'string') return undefined;
  return KNOWN_CODE_FORMATS.some((format) => format.test(code)) ? code : undefined;
}

function framesOf(error: unknown): string[] {
  if (!(error instanceof Error) || typeof error.stack !== 'string') return [];
  return error.stack
    .split('\n')
    .filter((line) => STACK_FRAME.test(line) && CODE_FRAME.test(line))
    .slice(0, MAX_FRAMES)
    .map((line) => line.trim());
}

function fingerprintOf(kind: string, code: string | undefined, frames: string[]): string {
  return createHash('sha256')
    .update([kind, code ?? '', frames[0] ?? ''].join('|'))
    .digest('hex')
    .slice(0, FINGERPRINT_LENGTH);
}

function causeOf(error: unknown): unknown {
  return error instanceof Error ? error.cause : undefined;
}

/**
 * Reduces an error to what identifies the bug, without any message or property
 * that could hold personal data.
 *
 * @param error - Anything that was thrown
 * @returns The class, a recognised error code, stack frames, a grouping fingerprint
 *   and the same for up to three causes
 */
export function scrubError(error: unknown, depth = 0): ScrubbedError {
  const kind = kindOf(error);
  const code = knownCodeOf(error);
  const frames = framesOf(error);
  const scrubbed: ScrubbedError = { kind, frames, fingerprint: fingerprintOf(kind, code, frames) };
  if (code) scrubbed.code = code;

  const cause = causeOf(error);
  if (cause !== undefined && depth < MAX_CAUSES) scrubbed.causes = [scrubError(cause, depth + 1)];
  return scrubbed;
}

/** Somewhere a scrubbed report is sent besides the log, such as an error-tracking service. */
export type ErrorSink = (fault: ScrubbedError, context: ErrorContext) => Promise<void>;

/**
 * Records an error nobody expected: a bug or an outage. Resolves once every
 * sink has finished; a sink never makes it reject.
 */
export type ReportError = (
  logger: FastifyBaseLogger,
  error: unknown,
  context: ErrorContext,
) => Promise<void>;

/**
 * Creates the one function server code uses to record an unexpected error. The
 * error is scrubbed once; the redacting logger always gets it, and so does each sink.
 *
 * @param sinks - Where else to send the scrubbed report
 * @returns The reporter
 */
export function createErrorReporter(sinks: readonly ErrorSink[] = []): ReportError {
  return async (logger, error, context) => {
    const fault = scrubError(error);
    logger.error({ fault, route: context.route }, 'unhandled error');
    await Promise.all(sinks.map((sink) => sink(fault, context)));
  };
}

/** Reports to the redacting logger only. Used where no sink is configured, and in tests. */
export const reportUnexpectedError: ReportError = createErrorReporter();
