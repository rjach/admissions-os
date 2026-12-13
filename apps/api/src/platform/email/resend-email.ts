import { createHmac } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';

const RATE_LIMIT_PAUSE_MS = 1000;

/** For error tracking: the class names the failure; no message or address travels with it. */
export class EmailNotAcceptedError extends Error {
  constructor() {
    super('Email was not accepted by the provider');
    this.name = 'EmailNotAcceptedError';
  }
}

/** Resend acceptance is not proof of inbox delivery. Unknown means a timeout may have sent. */
export type EmailAcceptance = 'accepted' | 'rejected' | 'unknown';

export interface TransactionalEmail {
  to: string;
  subject: string;
  text: string;
  /** Stable for this one message. Never sent directly to the provider. */
  deliveryKey: string;
}

export interface EmailSender {
  send(message: TransactionalEmail): Promise<EmailAcceptance>;
  /** Provider message ID enables delivery-state reconciliation; fakes may omit it. */
  sendWithReceipt?(message: TransactionalEmail): Promise<{
    status: EmailAcceptance;
    providerEmailId?: string;
  }>;
}

export function createResendEmailSender(options: {
  apiKey: string;
  from: string;
  fetch: typeof fetch;
  /** Told of every send the provider did not accept. Never given the message. */
  onNotAccepted?: (status: Exclude<EmailAcceptance, 'accepted'>) => void;
  /** Injected by tests. */
  wait?: (ms: number) => Promise<void>;
}): EmailSender {
  const wait = options.wait ?? ((ms: number) => setTimeout(ms));
  const notAccepted = (status: Exclude<EmailAcceptance, 'accepted'>) => {
    options.onNotAccepted?.(status);
    return status;
  };
  const sendWithReceipt = async (message: TransactionalEmail) => {
    const headers = {
      authorization: `Bearer ${options.apiKey}`,
      'content-type': 'application/json',
      'Idempotency-Key': `aos/${createHmac('sha256', options.apiKey).update(message.deliveryKey).digest('hex')}`,
    };
    const body = JSON.stringify({
      from: options.from,
      to: [message.to],
      subject: message.subject,
      text: message.text,
    });
    let uncertain = false;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await options.fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers,
          body,
          signal: AbortSignal.timeout(5000),
        });
        if (response.ok) {
          const result: unknown = await response.json().catch(() => null);
          const providerEmailId =
            typeof result === 'object' &&
            result !== null &&
            'id' in result &&
            typeof result.id === 'string'
              ? result.id
              : undefined;
          return { status: 'accepted' as const, ...(providerEmailId ? { providerEmailId } : {}) };
        }
        // 409: the same key is still in flight, so the first request may yet send.
        if (response.status === 409 || response.status >= 500) uncertain = true;
        else if (response.status !== 429) return { status: notAccepted('rejected') };
        else if (attempt === 0) await wait(RATE_LIMIT_PAUSE_MS);
      } catch {
        uncertain = true;
      }
    }
    return { status: notAccepted(uncertain ? 'unknown' : 'rejected') };
  };
  return {
    sendWithReceipt,
    send: async (message) => (await sendWithReceipt(message)).status,
  };
}

export function staffInviteEmail(to: string, inviteUrl: string): TransactionalEmail {
  return {
    to,
    subject: 'Your Admissions OS staff invitation',
    text: `You have been invited to Admissions OS. Open this link to accept your invitation:\n${inviteUrl}\n\nThis link expires. If you did not expect this invitation, you can ignore this message.`,
    deliveryKey: `staff-invite:${inviteUrl}`,
  };
}

export function portalInviteEmail(to: string, inviteUrl: string): TransactionalEmail {
  return {
    to,
    subject: 'Your Admissions OS student portal invitation',
    text: `You have been invited to the Admissions OS student portal. Open this link to request a one-time sign-in code:\n${inviteUrl}\n\nThis link expires in 72 hours. If you did not expect this invitation, you can ignore this message.`,
    deliveryKey: `portal-invite:${inviteUrl}`,
  };
}

export function adminSignInAlertEmail(
  to: string,
  staffId: string,
  at: Date,
  requestId: string,
  context: { clientAddress: string; userAgent: string },
): TransactionalEmail {
  return {
    to,
    subject: 'Admissions OS admin sign-in alert',
    text: `An Admissions OS administrator completed two-factor sign-in at ${at.toISOString()}. Staff ID: ${staffId}. Client address: ${context.clientAddress}. Device: ${context.userAgent}. If this was unexpected, review platform audit events and revoke the account's sessions.`,
    deliveryKey: `admin-sign-in:${requestId}:${to}`,
  };
}

export function portalCodeEmail(to: string, code: string, issuance: string): TransactionalEmail {
  return {
    to,
    subject: 'Your Admissions OS sign-in code',
    text: `Your Admissions OS sign-in code is ${code}. It expires in 10 minutes. If you did not request it, you can ignore this message.`,
    deliveryKey: `portal-code:${issuance}:${code}`,
  };
}

export function complianceReminderEmail(
  to: string,
  reminder: { licenceId: string; branchName: string; expiresOn: string; threshold: string },
): TransactionalEmail {
  return {
    to,
    subject: 'Admissions OS licence renewal reminder',
    text: `A licence renewal needs attention for ${reminder.branchName}. Expiry date: ${reminder.expiresOn}. Open the compliance board to review the task.`,
    deliveryKey: `licence-reminder:${reminder.licenceId}:${reminder.threshold}:${reminder.expiresOn}`,
  };
}
