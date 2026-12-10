import { z } from 'zod';
import {
  WhatsAppGatewayError,
  type TemplateCategory,
  type TemplateStatus,
  type WhatsAppGateway,
  type WhatsAppNumber,
} from './whatsapp-gateway';

/**
 * The WhatsApp gateway against Meta's Graph API (`WHATSAPP_MODE=meta`), with
 * `fetch` from the platform. No Meta SDK.
 *
 * Written from Meta's documentation as read on 9 December 2026. Every call
 * marked "to confirm against the real app" is unproven until the Meta app
 * exists and has passed App Review; the founder runs the first connect by hand.
 *
 * Nothing Meta answers is logged or put in an error: errors carry a code and
 * Meta's numeric error code only.
 */

const GRAPH_ORIGIN = 'https://graph.facebook.com';
const DIALOG_ORIGIN = 'https://www.facebook.com';
const REQUEST_TIMEOUT_MS = 10_000;
/** IDs from Meta are decimal digits. Checked before they go into a URL path. */
const META_ID_PATTERN = /^\d{1,30}$/;
/** WhatsApp IDs of contacts are the number with its country code, digits only. */
const WA_ID_PATTERN = /^\d{5,20}$/;
/** More WABAs than one consultancy connects in one go; a bound on the calls, not a rule. */
const MAX_WABAS_PER_TOKEN = 10;
const TEMPLATE_PAGE_SIZE = 100;
/** Meta caps a template body at 1,024 characters; anything longer is not a body we understand. */
const MAX_TEMPLATE_BODY_LENGTH = 1024;
const MANAGEMENT_SCOPE = 'whatsapp_business_management';
// To confirm against the real app: the Embedded Signup `extras` for coexistence (keeping
// the WhatsApp Business app on the number). Meta documents featureType
// `whatsapp_business_app_onboarding` and sessionInfoVersion 3 for Embedded Signup v4.
const EMBEDDED_SIGNUP_EXTRAS = JSON.stringify({
  setup: {},
  featureType: 'whatsapp_business_app_onboarding',
  sessionInfoVersion: '3',
});

export interface MetaGraphSettings {
  appId: string;
  appSecret: string;
  /** The Embedded Signup configuration. */
  configId: string;
  /** For example `v23.0`. */
  graphVersion: string;
  fetch: typeof fetch;
}

const MetaErrorSchema = z.object({ error: z.object({ code: z.number().int() }) });
const TokenSchema = z.object({ access_token: z.string().min(1) });
const DebugTokenSchema = z.object({
  data: z.object({
    granular_scopes: z
      .array(z.object({ scope: z.string(), target_ids: z.array(z.string()).optional() }))
      .default([]),
  }),
});
const PhoneNumbersSchema = z.object({
  data: z.array(
    z.object({
      id: z.string().regex(META_ID_PATTERN),
      display_phone_number: z.string().min(1).max(40),
      verified_name: z.string().max(200).optional(),
    }),
  ),
});
const SuccessSchema = z.object({ success: z.literal(true) });
const SentSchema = z.object({
  messages: z.array(z.object({ id: z.string().min(1).max(256) })).min(1),
});
const TemplatesSchema = z.object({
  data: z.array(
    z.object({
      name: z.string().min(1).max(512),
      language: z.string().min(1).max(20),
      category: z.string().optional(),
      status: z.string().optional(),
      components: z
        .array(
          z.object({ type: z.string(), text: z.string().max(MAX_TEMPLATE_BODY_LENGTH).optional() }),
        )
        .optional(),
    }),
  ),
});

/** Positional variables, `{{1}}`. Named variables are not supported yet (to confirm against the real app). */
const POSITIONAL_VARIABLE = /\{\{\s*(\d{1,2})\s*\}\}/g;

function bodyOf(
  components: { type: string; text?: string | undefined }[] | undefined,
): string | null {
  return components?.find((component) => component.type.toUpperCase() === 'BODY')?.text ?? null;
}

/**
 * The number of positional variables in a template body: the highest `{{n}}`.
 *
 * @param bodyText - The body as Meta holds it
 */
export function countTemplateParameters(bodyText: string | null): number {
  if (bodyText === null) return 0;
  let highest = 0;
  for (const match of bodyText.matchAll(POSITIONAL_VARIABLE)) {
    highest = Math.max(highest, Number(match[1]));
  }
  return highest;
}

const KNOWN_CATEGORIES = new Set<string>(['marketing', 'utility', 'authentication']);
const KNOWN_STATUSES = new Set<string>(['approved', 'pending', 'rejected', 'paused', 'disabled']);

function categoryOf(value: string | undefined): TemplateCategory {
  const lower = value?.toLowerCase() ?? '';
  return KNOWN_CATEGORIES.has(lower) ? (lower as TemplateCategory) : 'other';
}

function statusOf(value: string | undefined): TemplateStatus {
  const lower = value?.toLowerCase() ?? '';
  return KNOWN_STATUSES.has(lower) ? (lower as TemplateStatus) : 'other';
}

function assertMetaId(value: string): string {
  if (!META_ID_PATTERN.test(value)) throw new WhatsAppGatewayError('meta_invalid_response');
  return value;
}

function assertWaId(value: string): string {
  // Not Meta's answer but our caller's input; refused the same way so nothing odd reaches a URL.
  if (!WA_ID_PATTERN.test(value)) throw new WhatsAppGatewayError('meta_refused');
  return value;
}

/**
 * @param settings - The Meta app's settings and the platform fetch
 * @returns The gateway
 */
export function createMetaGraphGateway(settings: MetaGraphSettings): WhatsAppGateway {
  const graph = (path: string): URL => new URL(`${GRAPH_ORIGIN}/${settings.graphVersion}/${path}`);
  const appAccessToken = `${settings.appId}|${settings.appSecret}`;

  async function call<TResult>(
    url: URL,
    schema: z.ZodType<TResult>,
    init: { method: 'GET' | 'POST'; accessToken: string; body?: unknown },
  ): Promise<TResult> {
    let response: Response;
    try {
      response = await settings.fetch(url, {
        method: init.method,
        // Tokens go in a header, not the URL, so they do not sit in Meta's or a proxy's URL logs.
        headers: {
          authorization: `Bearer ${init.accessToken}`,
          ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new WhatsAppGatewayError('meta_unreachable');
    }
    const json: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const metaError = MetaErrorSchema.safeParse(json);
      throw new WhatsAppGatewayError(
        'meta_refused',
        metaError.success ? metaError.data.error.code : null,
      );
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new WhatsAppGatewayError('meta_invalid_response');
    return parsed.data;
  }

  async function numbersOfWaba(accessToken: string, wabaId: string): Promise<WhatsAppNumber[]> {
    const url = graph(`${assertMetaId(wabaId)}/phone_numbers`);
    url.searchParams.set('fields', 'id,display_phone_number,verified_name');
    const page = await call(url, PhoneNumbersSchema, { method: 'GET', accessToken });
    return page.data.map((number) => ({
      wabaId,
      phoneNumberId: number.id,
      displayNumber: number.display_phone_number,
      verifiedName: number.verified_name ?? null,
    }));
  }

  return {
    dialogUrl: ({ state, redirectUri }) => {
      // To confirm against the real app: Embedded Signup opened as a plain OAuth dialog
      // (no Meta JavaScript SDK), returning a code to our redirect URI.
      const url = new URL(`${DIALOG_ORIGIN}/${settings.graphVersion}/dialog/oauth`);
      url.searchParams.set('client_id', settings.appId);
      url.searchParams.set('config_id', settings.configId);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('state', state);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('override_default_response_type', 'true');
      url.searchParams.set('extras', EMBEDDED_SIGNUP_EXTRAS);
      return url.toString();
    },

    exchangeCode: async ({ code, redirectUri }) => {
      // To confirm against the real app: the redirect URI must equal the dialog's exactly.
      const url = graph('oauth/access_token');
      url.searchParams.set('client_id', settings.appId);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('code', code);
      // Meta documents the secret as a query parameter on this call; the app token in the
      // header is sent as well. To confirm whether the header alone is accepted.
      url.searchParams.set('client_secret', settings.appSecret);
      const token = await call(url, TokenSchema, { method: 'GET', accessToken: appAccessToken });
      return { accessToken: token.access_token };
    },

    listNumbers: async (accessToken) => {
      // To confirm against the real app: the WABA IDs the business granted are listed in the
      // token's granular scopes, read with the app's own token.
      const url = graph('debug_token');
      url.searchParams.set('input_token', accessToken);
      const debug = await call(url, DebugTokenSchema, {
        method: 'GET',
        accessToken: appAccessToken,
      });
      const wabaIds = [
        ...new Set(
          debug.data.granular_scopes
            .filter((grant) => grant.scope === MANAGEMENT_SCOPE)
            .flatMap((grant) => grant.target_ids ?? []),
        ),
      ].slice(0, MAX_WABAS_PER_TOKEN);
      const numbers: WhatsAppNumber[] = [];
      // One call per WABA, at most MAX_WABAS_PER_TOKEN; usually one.
      for (const wabaId of wabaIds) numbers.push(...(await numbersOfWaba(accessToken, wabaId)));
      return numbers;
    },

    subscribeApp: async ({ accessToken, wabaId, callbackUrl, verifyToken }) => {
      // Meta docs read 9 December 2026: POST /<WABA_ID>/subscribed_apps with
      // override_callback_uri and verify_token. Meta checks the URL with the handshake first.
      await call(graph(`${assertMetaId(wabaId)}/subscribed_apps`), SuccessSchema, {
        method: 'POST',
        accessToken,
        body: { override_callback_uri: callbackUrl, verify_token: verifyToken },
      });
    },

    sendText: async ({ accessToken, phoneNumberId, to, text }) => {
      const sent = await call(graph(`${assertMetaId(phoneNumberId)}/messages`), SentSchema, {
        method: 'POST',
        accessToken,
        body: {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: assertWaId(to),
          type: 'text',
          text: { preview_url: false, body: text },
        },
      });
      return { metaMessageId: sent.messages[0]?.id ?? '' };
    },

    sendTemplate: async ({
      accessToken,
      phoneNumberId,
      to,
      templateName,
      language,
      parameters,
    }) => {
      const sent = await call(graph(`${assertMetaId(phoneNumberId)}/messages`), SentSchema, {
        method: 'POST',
        accessToken,
        body: {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: assertWaId(to),
          type: 'template',
          template: {
            name: templateName,
            language: { code: language },
            // Meta docs read 9 December 2026: body variables as text parameters, in order.
            ...(parameters.length > 0
              ? {
                  components: [
                    {
                      type: 'body',
                      parameters: parameters.map((text) => ({ type: 'text', text })),
                    },
                  ],
                }
              : {}),
          },
        },
      });
      return { metaMessageId: sent.messages[0]?.id ?? '' };
    },

    listTemplates: async ({ accessToken, wabaId }) => {
      const url = graph(`${assertMetaId(wabaId)}/message_templates`);
      url.searchParams.set('fields', 'name,language,category,status,components');
      url.searchParams.set('limit', TEMPLATE_PAGE_SIZE.toString());
      const page = await call(url, TemplatesSchema, { method: 'GET', accessToken });
      return page.data.map((template) => ({
        name: template.name,
        language: template.language,
        category: categoryOf(template.category),
        status: statusOf(template.status),
        bodyText: bodyOf(template.components),
        parameterCount: countTemplateParameters(bodyOf(template.components)),
      }));
    },
  };
}
