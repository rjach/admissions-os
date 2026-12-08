import type {
  PortalCodeMessage,
  PortalCodeSender,
} from '../platform/portal-auth/portal-code-sender';

/**
 * A portal code sender that keeps the codes in memory, so a test can play
 * the student reading their email.
 */
export function createCapturingCodeSender() {
  const sent: PortalCodeMessage[] = [];
  const sender: PortalCodeSender = {
    send: (message) => {
      sent.push(message);
      return Promise.resolve();
    },
  };
  return {
    sender,
    sent,
    /** The latest code sent to one account. */
    lastCodeFor(accountId: string): string {
      const message = sent.findLast((candidate) => candidate.accountId === accountId);
      if (!message) throw new Error(`No code was sent to account ${accountId}`);
      return message.code;
    },
  };
}
