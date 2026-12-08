import { createHash, randomBytes } from 'node:crypto';
import {
  WhatsAppGatewayError,
  type SentMessage,
  type WhatsAppGateway,
  type WhatsAppNumber,
  type WhatsAppTemplate,
} from './whatsapp-gateway';

/**
 * The WhatsApp gateway for development and tests (`WHATSAPP_MODE=fake`, refused
 * in production). Nothing leaves the process. The dialog URL sends the browser
 * straight back to the staff app's callback with a fake code, so the connect
 * flow can be walked through locally with no Meta app.
 *
 * Each code yields its own number, derived from the code, so two organisations
 * connecting in one test get different phone number IDs. Display numbers are
 * obviously invalid (`+000 ...`).
 */

const FAKE_CODE_PREFIX = 'fake-code-';
const FAKE_TOKEN_PREFIX = 'fake-token-';
const FAKE_CODE_BYTES = 12;
const ID_DIGITS = 15;

export interface FakeWhatsAppGateway extends WhatsAppGateway {
  /** Every subscription made, in order. */
  readonly subscriptions: { wabaId: string; callbackUrl: string }[];
  /** Every message sent, in order. Synthetic data only. */
  readonly sent: {
    phoneNumberId: string;
    to: string;
    text?: string;
    templateName?: string;
    parameters?: readonly string[];
  }[];
  /** Makes the next call fail with this code. */
  failNext(failure: WhatsAppGatewayError['failure']): void;
}

function digitsOf(seed: string): string {
  const hex = createHash('sha256').update(seed, 'utf8').digest('hex');
  return BigInt(`0x${hex.slice(0, 16)}`)
    .toString()
    .padStart(ID_DIGITS, '1')
    .slice(0, ID_DIGITS);
}

/** The number a fake code connects. Exported so tests can post events for it. */
export function fakeNumberForCode(code: string): WhatsAppNumber {
  const digits = digitsOf(code);
  return {
    wabaId: digitsOf(`waba:${code}`),
    phoneNumberId: digits,
    displayNumber: `+000 ${digits.slice(0, 4)} ${digits.slice(4, 8)}`,
    verifiedName: 'Synthetic Consultancy',
  };
}

const FAKE_TEMPLATES: WhatsAppTemplate[] = [
  {
    name: 'synthetic_follow_up',
    language: 'en_US',
    category: 'utility',
    status: 'approved',
    bodyText: 'Hello {{1}}, this is a synthetic follow-up from your counsellor.',
    parameterCount: 1,
  },
  {
    name: 'synthetic_pending',
    language: 'en_US',
    category: 'marketing',
    status: 'pending',
    bodyText: 'A synthetic template waiting for review.',
    parameterCount: 0,
  },
];

/**
 * @returns A fake gateway with its own memory
 */
export function createFakeWhatsAppGateway(): FakeWhatsAppGateway {
  let pendingFailure: WhatsAppGatewayError['failure'] | null = null;
  let sentCount = 0;
  const subscriptions: FakeWhatsAppGateway['subscriptions'] = [];
  const sent: FakeWhatsAppGateway['sent'] = [];

  function failIfAsked(): void {
    if (pendingFailure === null) return;
    const failure = pendingFailure;
    pendingFailure = null;
    throw new WhatsAppGatewayError(failure);
  }

  /** Runs a fake call, turning a throw into a rejected promise as a real call would. */
  function attempt<TResult>(work: () => TResult): Promise<TResult> {
    try {
      failIfAsked();
      return Promise.resolve(work());
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error('fake gateway failed'));
    }
  }

  function codeOf(accessToken: string): string {
    if (!accessToken.startsWith(FAKE_TOKEN_PREFIX)) throw new WhatsAppGatewayError('meta_refused');
    return accessToken.slice(FAKE_TOKEN_PREFIX.length);
  }

  function accepted(): SentMessage {
    sentCount += 1;
    return { metaMessageId: `wamid.fake.${sentCount.toString()}` };
  }

  return {
    subscriptions,
    sent,
    failNext: (failure) => {
      pendingFailure = failure;
    },
    dialogUrl: ({ state, redirectUri }) => {
      const url = new URL(redirectUri);
      url.searchParams.set(
        'code',
        `${FAKE_CODE_PREFIX}${randomBytes(FAKE_CODE_BYTES).toString('hex')}`,
      );
      url.searchParams.set('state', state);
      return url.toString();
    },
    exchangeCode: ({ code }) =>
      attempt(() => {
        if (!code.startsWith(FAKE_CODE_PREFIX)) throw new WhatsAppGatewayError('meta_refused');
        return { accessToken: `${FAKE_TOKEN_PREFIX}${code}` };
      }),
    listNumbers: (accessToken) => attempt(() => [fakeNumberForCode(codeOf(accessToken))]),
    subscribeApp: ({ accessToken, wabaId, callbackUrl }) =>
      attempt(() => {
        codeOf(accessToken);
        subscriptions.push({ wabaId, callbackUrl });
      }),
    sendText: ({ accessToken, phoneNumberId, to, text }) =>
      attempt(() => {
        codeOf(accessToken);
        sent.push({ phoneNumberId, to, text });
        return accepted();
      }),
    sendTemplate: ({ accessToken, phoneNumberId, to, templateName, parameters }) =>
      attempt(() => {
        codeOf(accessToken);
        sent.push({ phoneNumberId, to, templateName, parameters });
        return accepted();
      }),
    listTemplates: ({ accessToken }) =>
      attempt(() => {
        codeOf(accessToken);
        return FAKE_TEMPLATES;
      }),
  };
}
