const RESEND_EMAILS_URL = 'https://api.resend.com/emails';
const SEND_TIMEOUT_MS = 10_000;

export interface EmailConfig {
  apiKey: string;
  to: string;
  from: string;
}

export interface PlainEmail {
  subject: string;
  text: string;
  /** Where a reply goes: the person who asked. */
  replyTo: string;
}

export type SendResult =
  | { ok: true }
  | { ok: false; reason: 'rejected'; status: number }
  | { ok: false; reason: 'unreachable' };

/**
 * Sends one plain-text email through Resend's HTTP API. No SDK: one request, no retries,
 * so a person is never sent two copies.
 *
 * @param config - the API key and addresses from the environment
 * @param email - subject, body and reply-to address
 * @param fetchImpl - the fetch to use (tests pass a fake)
 * @returns ok, or why it failed; never the response body, which can echo what was sent
 */
export async function sendPlainEmail(
  config: EmailConfig,
  email: PlainEmail,
  fetchImpl: typeof fetch = fetch,
): Promise<SendResult> {
  try {
    const response = await fetchImpl(RESEND_EMAILS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: config.from,
        to: [config.to],
        reply_to: email.replyTo,
        subject: email.subject,
        text: email.text,
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (response.ok) return { ok: true };
    return { ok: false, reason: 'rejected', status: response.status };
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
}
