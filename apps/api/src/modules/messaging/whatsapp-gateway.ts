/**
 * What Admissions OS asks of Meta's WhatsApp Business Platform (ADR-0008,
 * area 9). One interface, two implementations: the Graph API
 * (`meta-graph-gateway.ts`) and an in-memory fake for development and tests
 * (`fake-whatsapp-gateway.ts`), as for document storage and the portal code
 * sender. Only this module talks to Meta.
 *
 * Access tokens pass through these calls in clear and nowhere else: callers
 * open the sealed token just before the call and never log it.
 */

/** A phone number the business's token can see, inside one WhatsApp Business Account. */
export interface WhatsAppNumber {
  /** The WhatsApp Business Account (WABA) the number belongs to. */
  wabaId: string;
  /** Meta's ID for the number. Webhook events name it in `metadata.phone_number_id`. */
  phoneNumberId: string;
  /** The consultancy's own number, as Meta formats it. Internal, not personal. */
  displayNumber: string;
  /** The business name Meta verified for the number, when it has one. */
  verifiedName: string | null;
}

export const TEMPLATE_CATEGORIES = ['marketing', 'utility', 'authentication', 'other'] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

export const TEMPLATE_STATUSES = [
  'approved',
  'pending',
  'rejected',
  'paused',
  'disabled',
  'other',
] as const;
export type TemplateStatus = (typeof TEMPLATE_STATUSES)[number];

/** A message template as Meta lists it for a WABA. */
export interface WhatsAppTemplate {
  name: string;
  /** Meta's language code, for example `en_US`. */
  language: string;
  category: TemplateCategory;
  status: TemplateStatus;
  /** The body component's text with `{{1}}` placeholders, or null when Meta gave none. */
  bodyText: string | null;
  /** How many positional `{{n}}` variables the body has (the highest n). */
  parameterCount: number;
}

/** Meta accepted a message for delivery. Delivery states arrive later on the webhook. */
export interface SentMessage {
  metaMessageId: string;
}

/** Why a call to Meta failed. A plain code: safe to store on a job and to log. */
export const WHATSAPP_GATEWAY_FAILURES = [
  // Meta answered with an error (expired code, missing permission, bad number).
  'meta_refused',
  // No answer in time, or the network failed. Worth another try.
  'meta_unreachable',
  // Meta answered something we do not understand. Usually an API version change.
  'meta_invalid_response',
] as const;
export type WhatsAppGatewayFailure = (typeof WHATSAPP_GATEWAY_FAILURES)[number];

/** A failed call to Meta. Carries a code and Meta's numeric error code, never a response body. */
export class WhatsAppGatewayError extends Error {
  readonly failure: WhatsAppGatewayFailure;
  /** Meta's `error.code`, when Meta gave one. A number, never text. */
  readonly metaErrorCode: number | null;

  constructor(failure: WhatsAppGatewayFailure, metaErrorCode: number | null = null) {
    super(`WhatsApp gateway call failed: ${failure}`);
    this.name = 'WhatsAppGatewayError';
    this.failure = failure;
    this.metaErrorCode = metaErrorCode;
  }
}

export interface WhatsAppGateway {
  /**
   * The URL of Meta's Embedded Signup dialog, opened by the staff app in a popup.
   *
   * @param input - The single-use state, and where Meta sends the browser back
   */
  dialogUrl(input: { state: string; redirectUri: string }): string;
  /**
   * Exchanges the code from the dialog for the business's access token.
   *
   * @throws WhatsAppGatewayError
   */
  exchangeCode(input: { code: string; redirectUri: string }): Promise<{ accessToken: string }>;
  /**
   * The WABAs and phone numbers the token was granted.
   *
   * @throws WhatsAppGatewayError
   */
  listNumbers(accessToken: string): Promise<WhatsAppNumber[]>;
  /**
   * Subscribes our app to a WABA's webhooks, sending them to this organisation's callback URL.
   *
   * @throws WhatsAppGatewayError
   */
  subscribeApp(input: {
    accessToken: string;
    wabaId: string;
    callbackUrl: string;
    verifyToken: string;
  }): Promise<void>;
  /**
   * Sends a free-form text. Meta refuses it outside the 24-hour window.
   *
   * @param input.to - The contact's WhatsApp ID (digits)
   * @throws WhatsAppGatewayError
   */
  sendText(input: {
    accessToken: string;
    phoneNumberId: string;
    to: string;
    text: string;
  }): Promise<SentMessage>;
  /**
   * Sends an approved template, with its body variables in order (none for a template without).
   *
   * @throws WhatsAppGatewayError
   */
  sendTemplate(input: {
    accessToken: string;
    phoneNumberId: string;
    to: string;
    templateName: string;
    language: string;
    parameters: readonly string[];
  }): Promise<SentMessage>;
  /**
   * The WABA's templates, first page only (up to 100).
   *
   * @throws WhatsAppGatewayError
   */
  listTemplates(input: { accessToken: string; wabaId: string }): Promise<WhatsAppTemplate[]>;
}
