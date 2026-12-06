/**
 * The website's log. Events are fixed names with a few numbers or codes: never a submitted
 * field, an email address or a client address (.claude/rules/personal-data.md).
 */
export type LogEvent =
  | { event: 'demo_request.email_not_configured' }
  | { event: 'demo_request.sent' }
  | { event: 'demo_request.send_failed'; reason: 'rejected' | 'unreachable'; status?: number }
  | { event: 'demo_request.rate_limited' }
  | { event: 'demo_request.honeypot' };

export type LogWriter = (line: string) => void;

const writeToStdout: LogWriter = (line) => {
  process.stdout.write(`${line}\n`);
};

/**
 * Writes one JSON line.
 *
 * @param entry - the event and its allowed fields
 * @param write - where the line goes (tests pass their own)
 */
export function log(entry: LogEvent, write: LogWriter = writeToStdout): void {
  write(JSON.stringify({ time: new Date().toISOString(), app: 'website', ...entry }));
}
