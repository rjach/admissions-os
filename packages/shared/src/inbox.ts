import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { pageOf, PageQuerySchema } from './pagination';
import {
  MemberRefSchema,
  NoteTextSchema,
  PageLimitSchema,
  SearchTextSchema,
  TimestampSchema,
} from './records';
import {
  CHANNEL_ACCOUNT_STATUSES,
  CONVERSATION_STATUSES,
  DELIVERY_STATES,
  MESSAGE_DIRECTIONS,
  MESSAGE_TYPES,
  OPT_IN_SOURCES,
} from './whatsapp';

/**
 * The WhatsApp inbox (`/inbox`, Release 1 area 9, part B): conversations,
 * messages, notes, sending, templates, assignment, links, opt-in, the upload
 * link and AI suggestions.
 */

/** Meta's limit on a text message body. */
export const MAX_WHATSAPP_TEXT_LENGTH = 4096;
/** More variables than any template we have seen; Meta's own limit is higher. */
export const MAX_TEMPLATE_PARAMETERS = 10;
const MAX_TEMPLATE_PARAMETER_LENGTH = 200;
const MAX_CURSOR_LENGTH = 64;

/**
 * `mine`: assigned to me; `unassigned`: nobody's yet; `all`: everything I may see;
 * `needs_reply`: open conversations whose newest message is from the contact,
 * the longest wait first (the `status` filter does not apply).
 */
export const CONVERSATION_VIEWS = ['mine', 'unassigned', 'all', 'needs_reply'] as const;
export type ConversationView = (typeof CONVERSATION_VIEWS)[number];

/** `GET /inbox/conversations`. The cursor is the `nextCursor` of the previous page. */
export const ConversationListQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  cursor: z.optional(z.string().check(z.minLength(1), z.maxLength(MAX_CURSOR_LENGTH))),
  view: z._default(z.enum(CONVERSATION_VIEWS), 'all'),
  status: z._default(z.enum(CONVERSATION_STATUSES), 'open'),
});

export type ConversationListQuery = z.infer<typeof ConversationListQuerySchema>;

/**
 * `POST /inbox/conversations/search`: the contact's number or WhatsApp
 * profile name. Search text is personal data, so it is sent in a body, never
 * a URL. Latest activity first; without `status`, open and closed.
 */
export const ConversationSearchBodySchema = z.strictObject({
  text: SearchTextSchema,
  status: z.optional(z.enum(CONVERSATION_STATUSES)),
  cursor: z.optional(z.string().check(z.minLength(1), z.maxLength(MAX_CURSOR_LENGTH))),
  limit: PageLimitSchema,
});

export type ConversationSearchBody = z.infer<typeof ConversationSearchBodySchema>;

/** `GET /inbox/conversations/:conversationId/messages` and `/notes`. */
export const InboxPageQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  cursor: z.optional(z.string().check(z.minLength(1), z.maxLength(MAX_CURSOR_LENGTH))),
});

export type InboxPageQuery = z.infer<typeof InboxPageQuerySchema>;

export const ConversationParamsSchema = z.strictObject({ conversationId: ObjectIdSchema });

export const CONVERSATION_LINK_KINDS = ['student', 'lead'] as const;

/** The lead or student a conversation belongs to, with the name on that record. */
export const ConversationLinkSchema = z.object({
  kind: z.enum(CONVERSATION_LINK_KINDS),
  id: z.string(),
  name: z.string(),
});

/**
 * The 24-hour window for free-form replies, computed on the server. Open
 * until `closesAt` (exclusive): 24 hours after the contact's last message.
 */
export const ReplyWindowSchema = z.object({
  open: z.boolean(),
  /** Null when the contact has never written. */
  closesAt: z.nullable(z.string()),
});

/**
 * Who a conversation is with, as the inbox names it: the linked record's
 * name, else the WhatsApp profile name, else the number. Shared by the
 * conversation list and the held-messages list, so both show the same name
 * under the same visibility rules.
 */
export const ConversationContactSchema = z.object({
  /** `+` and the WhatsApp ID. Personal. */
  contactPhone: z.string(),
  /** The name the contact set in WhatsApp. Personal, and not a document name. */
  profileName: z.nullable(z.string()),
  link: z.nullable(ConversationLinkSchema),
});

export type ConversationContact = z.infer<typeof ConversationContactSchema>;

export const ConversationListItemSchema = z.object({
  id: z.string(),
  status: z.enum(CONVERSATION_STATUSES),
  ...ConversationContactSchema.shape,
  assignedTo: z.nullable(MemberRefSchema),
  unreadCount: z.number(),
  lastMessageAt: z.string(),
  /** A document or image arrived in chat: prompt the upload link. */
  documentReceived: z.boolean(),
  /** The type of the contact's newest message (`audio`: a voice message). Null before one arrives. */
  lastInboundType: z.nullable(z.enum(MESSAGE_TYPES)),
  /** The newest message is from the contact and nobody has answered it yet. */
  awaitingReply: z.boolean(),
  window: ReplyWindowSchema,
});

export type ConversationListItem = z.infer<typeof ConversationListItemSchema>;

export const OptInSchema = z.object({
  /** When the contact agreed, as staff recorded it. */
  agreedAt: z.string(),
  source: z.enum(OPT_IN_SOURCES),
  recordedBy: z.nullable(MemberRefSchema),
});

export const OPT_IN_EVENT_KINDS = ['opt_in', 'opt_out'] as const;

/** One opt-in or opt-out as staff recorded it. The history is never changed. */
export const OptInEventSchema = z.object({
  kind: z.enum(OPT_IN_EVENT_KINDS),
  /** Null for an opt-out. */
  source: z.nullable(z.enum(OPT_IN_SOURCES)),
  /** When the contact agreed. Null for an opt-out. */
  agreedAt: z.nullable(z.string()),
  recordedBy: z.nullable(MemberRefSchema),
  recordedAt: z.string(),
});

/** Why the upload link button cannot send now. Null when it can. */
export const UPLOAD_LINK_BLOCKS = [
  'not_linked_to_student',
  'portal_account_missing',
  'portal_off',
  'window_closed',
  'number_disconnected',
] as const;
export type UploadLinkBlock = (typeof UPLOAD_LINK_BLOCKS)[number];

/** Why AI suggestions are not available for this conversation. Null when they are. */
export const INBOX_ASSISTANCE_BLOCKS = [
  'not_linked_to_student',
  'turned_off',
  'not_set_up',
  'switched_off',
  'consent_missing',
  'budget_used',
] as const;
export type InboxAssistanceBlock = (typeof INBOX_ASSISTANCE_BLOCKS)[number];

/** `GET /inbox/conversations/:conversationId`. */
export const ConversationSchema = z.object({
  ...ConversationListItemSchema.shape,
  channel: z.object({
    id: z.string(),
    /** The consultancy's own number. */
    displayNumber: z.string(),
    status: z.enum(CHANNEL_ACCOUNT_STATUSES),
  }),
  lastInboundAt: z.nullable(z.string()),
  optIn: z.nullable(OptInSchema),
  /** Every opt-in and opt-out, newest first, at most the latest 20. */
  optInHistory: z.array(OptInEventSchema),
  /** Free text may be sent now: the window is open and the number connected. */
  textAllowed: z.boolean(),
  /** An approved template may be sent now: the window is open or opt-in is recorded. */
  templatesAllowed: z.boolean(),
  uploadLink: z.object({
    available: z.boolean(),
    blockedBy: z.nullable(z.enum(UPLOAD_LINK_BLOCKS)),
  }),
  assistance: z.object({
    available: z.boolean(),
    blockedBy: z.nullable(z.enum(INBOX_ASSISTANCE_BLOCKS)),
  }),
  createdAt: z.string(),
});

export type Conversation = z.infer<typeof ConversationSchema>;

/**
 * Why a send failed, as the send job records it. `meta_refused`, `meta_unreachable`,
 * `meta_invalid_response` come from the call to Meta (with Meta's numeric code when given);
 * `number_disconnected`: the number was disconnected before the send;
 * `send_interrupted`: the send was cut off and may or may not have reached Meta, so it is
 * not tried again; `delivery_failed`: Meta accepted it and later reported it undelivered.
 */
export const SEND_FAILURES = [
  'meta_refused',
  'meta_unreachable',
  'meta_invalid_response',
  'number_disconnected',
  'send_interrupted',
  'delivery_failed',
] as const;

export const InboxMessageSchema = z.object({
  id: z.string(),
  direction: z.enum(MESSAGE_DIRECTIONS),
  type: z.enum(MESSAGE_TYPES),
  /** Personal. A template's text with its variables filled in. Null for media. */
  text: z.nullable(z.string()),
  template: z.nullable(z.object({ name: z.string(), language: z.string() })),
  sentAt: z.string(),
  /** Outbound only. */
  deliveryState: z.nullable(z.enum(DELIVERY_STATES)),
  failure: z.nullable(
    z.object({ code: z.enum(SEND_FAILURES), metaErrorCode: z.nullable(z.number()) }),
  ),
  sentBy: z.nullable(MemberRefSchema),
  /** A document or image that arrived in chat. The file is not downloaded. */
  media: z.nullable(
    z.object({ mimeType: z.nullable(z.string()), sizeBytes: z.nullable(z.number()) }),
  ),
});

export type InboxMessage = z.infer<typeof InboxMessageSchema>;

/** A message staff typed. Personal. */
export const WhatsAppTextSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(MAX_WHATSAPP_TEXT_LENGTH));

const TemplateParameterSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(MAX_TEMPLATE_PARAMETER_LENGTH));

/** `POST /inbox/conversations/:conversationId/messages`. */
export const SendMessageBodySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('text'),
    text: WhatsAppTextSchema,
    /**
     * The ready reply suggestion of this conversation the text started from, if
     * any. The text is what the person sends, edited or not; this records where
     * it came from.
     */
    fromSuggestionId: z.optional(ObjectIdSchema),
  }),
  z.strictObject({
    kind: z.literal('template'),
    templateId: ObjectIdSchema,
    /** `{{1}}`, `{{2}}` and so on, in order. Exactly as many as the template has. */
    parameters: z.array(TemplateParameterSchema).check(z.maxLength(MAX_TEMPLATE_PARAMETERS)),
  }),
]);

export type SendMessageBody = z.infer<typeof SendMessageBodySchema>;

export const MESSAGE_TEMPLATE_CATEGORIES = [
  'marketing',
  'utility',
  'authentication',
  'other',
] as const;
export const MESSAGE_TEMPLATE_STATUSES = [
  'approved',
  'pending',
  'rejected',
  'paused',
  'disabled',
  'other',
] as const;

/**
 * Kinds of wording we never send (`.claude/rules/claims-and-wording.md`). The
 * API's wording filter reports these; a template whose body has any carries
 * them as a warning.
 */
export const WORDING_CATEGORIES = [
  'promised_outcome',
  'outcome_prediction',
  'migration_promise',
  'inducement',
  'accusation',
  'authenticity_verdict',
] as const;
export type WordingCategory = (typeof WORDING_CATEGORIES)[number];

export const MessageTemplateSchema = z.object({
  id: z.string(),
  name: z.string(),
  language: z.string(),
  category: z.enum(MESSAGE_TEMPLATE_CATEGORIES),
  /** Only `approved` templates can be sent. */
  status: z.enum(MESSAGE_TEMPLATE_STATUSES),
  /** The body as Meta holds it, with `{{1}}` placeholders. Null when Meta gave none. */
  bodyText: z.nullable(z.string()),
  parameterCount: z.number(),
  /**
   * Kinds of banned wording found in the body at the last sync. Empty when none.
   * A warning for the sender: the template is Meta's approved text and still sendable.
   */
  wordingWarning: z.array(z.enum(WORDING_CATEGORIES)),
  syncedAt: z.string(),
});

/** `GET /inbox/conversations/:conversationId/templates`: the templates of the conversation's number. */
export const ConversationTemplatesSchema = z.object({
  items: z.array(MessageTemplateSchema),
  templatesAllowed: z.boolean(),
});

/**
 * Longest cursor `GET /settings/whatsapp/templates` issues: a template name of
 * up to 512 characters (Meta's limit, as the gateway reads it), base64url
 * encoded at up to three bytes per character, a dot and an ID.
 */
const MAX_TEMPLATE_CURSOR_LENGTH = 2100;

/**
 * `GET /settings/whatsapp/templates`: one number's synced templates, by name.
 * The cursor is the `nextCursor` of the previous page.
 */
export const ChannelTemplatesQuerySchema = z.strictObject({
  channelAccountId: ObjectIdSchema,
  cursor: z.optional(z.string().check(z.minLength(1), z.maxLength(MAX_TEMPLATE_CURSOR_LENGTH))),
  limit: PageLimitSchema,
});

export type ChannelTemplatesQuery = z.infer<typeof ChannelTemplatesQuerySchema>;

export const ChannelTemplatePageSchema = pageOf(MessageTemplateSchema);

export type ChannelTemplatePage = z.infer<typeof ChannelTemplatePageSchema>;

/** `POST /settings/whatsapp/templates/sync`. */
export const SyncTemplatesBodySchema = z.strictObject({ channelAccountId: ObjectIdSchema });

export const TemplateSyncParamsSchema = z.strictObject({ channelAccountId: ObjectIdSchema });

export const TEMPLATE_SYNC_STATUSES = ['queued', 'running', 'succeeded', 'failed'] as const;

/** The latest sync of one number's templates. Poll while `queued` or `running`. */
export const TemplateSyncStatusSchema = z.object({
  channelAccountId: z.string(),
  /** Null when the number's templates were never synced. */
  status: z.nullable(z.enum(TEMPLATE_SYNC_STATUSES)),
  /** `meta_refused`, `meta_unreachable`, `meta_invalid_response`, `number_disconnected`. */
  failure: z.nullable(z.string()),
  templateCount: z.number(),
  lastSyncedAt: z.nullable(z.string()),
});

/** `POST /inbox/conversations/:conversationId/assign`. Null leaves it unassigned. */
export const AssignConversationBodySchema = z.strictObject({
  memberId: z.nullable(ObjectIdSchema),
});

export const ConversationNoteSchema = z.object({
  id: z.string(),
  text: z.string(),
  author: z.nullable(MemberRefSchema),
  createdAt: z.string(),
});

/** Notes are immutable: a correction is a new note. */
export const CreateConversationNoteBodySchema = z.strictObject({ text: NoteTextSchema });

/** `POST /inbox/conversations/:conversationId/link`. `none` removes the link. */
export const LinkConversationBodySchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('student'), studentId: ObjectIdSchema }),
  z.strictObject({ kind: z.literal('lead'), leadId: ObjectIdSchema }),
  z.strictObject({ kind: z.literal('none') }),
]);

export type LinkConversationBody = z.infer<typeof LinkConversationBodySchema>;

/** `POST /inbox/conversations/:conversationId/opt-in`. `agreedAt` defaults to now; never later. */
export const RecordOptInBodySchema = z.strictObject({
  source: z.enum(OPT_IN_SOURCES),
  agreedAt: z.optional(TimestampSchema),
});

export type RecordOptInBody = z.infer<typeof RecordOptInBodySchema>;

/** Why staff cleared the "a document arrived in chat" banner without sending the upload link. */
export const DOCUMENT_HANDLED_REASONS = ['not_evidence', 'already_uploaded', 'other'] as const;

/** `POST /inbox/conversations/:conversationId/document-handled`. */
export const DocumentHandledBodySchema = z.strictObject({
  reason: z.optional(z.enum(DOCUMENT_HANDLED_REASONS)),
});

export type DocumentHandledBody = z.infer<typeof DocumentHandledBodySchema>;

export const ConversationChangeResultSchema = z.object({ conversationId: z.string() });

/** `POST .../messages` and `POST .../upload-link`: the message, saved as `queued`. */
export const SendMessageResultSchema = InboxMessageSchema;

/**
 * A send held because it was queued before the organisation was suspended (founder,
 * 10 December 2026). It is not sent until a person sends or cancels it.
 * `GET /inbox/held-messages`.
 */
export const HeldMessageSchema = z.object({
  conversationId: z.string(),
  /** The conversation's contact, exactly as the conversation list gives it. */
  ...ConversationContactSchema.shape,
  message: InboxMessageSchema,
});

export type HeldMessage = z.infer<typeof HeldMessageSchema>;

export const HeldMessageParamsSchema = z.strictObject({ messageId: ObjectIdSchema });

/** `GET /inbox/held-messages`: oldest first; the cursor is the last message's ID. */
export const HeldMessagesQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  cursor: z.optional(ObjectIdSchema),
});

export type HeldMessagesQuery = z.infer<typeof HeldMessagesQuerySchema>;

/** `POST /inbox/held-messages/:messageId/send` and `/cancel`. */
export const HeldMessageChangeResultSchema = z.object({
  messageId: z.string(),
  deliveryState: z.enum(DELIVERY_STATES),
});

export type HeldMessageChangeResult = z.infer<typeof HeldMessageChangeResultSchema>;

export const INBOX_SUGGESTION_KINDS = ['reply', 'summary'] as const;
export type InboxSuggestionKind = (typeof INBOX_SUGGESTION_KINDS)[number];

export const INBOX_SUGGESTION_STATUSES = ['queued', 'ready', 'failed'] as const;

/**
 * What a ready suggestion is. `reply`: a draft to edit. `refer_to_documentation_officer`:
 * the contact asked about visa chances; the draft is our fixed sentence, not model text.
 * `declined`: the contact asked for something we do not write or advise on; no draft.
 * `summary`: a summary of the conversation for the colleague taking it over.
 */
export const INBOX_SUGGESTION_OUTCOMES = [
  'reply',
  'refer_to_documentation_officer',
  'declined',
  'summary',
] as const;

/** Why the model declined to draft a reply. The reply model chooses one of these. */
export const INBOX_REPLY_DECLINE_REASONS = [
  'statement_writing',
  'visa_strategy',
  'document_editing',
  'authenticity_verdict',
  'out_of_scope',
] as const;

/**
 * Why a ready suggestion has no text. The reply reasons, and `document_content`:
 * a summary declined because the messages are pasted document content, which is
 * checked through the upload, not summarised from chat.
 */
export const INBOX_SUGGESTION_DECLINE_REASONS = [
  ...INBOX_REPLY_DECLINE_REASONS,
  'document_content',
] as const;

/** Why a suggestion failed, for the screen to put in words. */
export const INBOX_SUGGESTION_FAILURES = [
  'turned_off',
  'not_set_up',
  'consent_missing',
  'budget_used',
  'ai_did_not_answer',
  'answer_not_usable',
  'not_linked_to_student',
  'nothing_to_read',
  'interrupted',
] as const;

/** `POST /inbox/conversations/:conversationId/suggestions`. */
export const RequestSuggestionBodySchema = z.strictObject({
  kind: z.enum(INBOX_SUGGESTION_KINDS),
});

export const SuggestionParamsSchema = z.strictObject({
  conversationId: ObjectIdSchema,
  suggestionId: ObjectIdSchema,
});

/**
 * A country pack a reply draft was grounded in. When any is `draft` or past
 * `nextReviewOn`, the model was told not to name documents, and the screen
 * says the pack is not current.
 */
export const InboxSuggestionPackSchema = z.object({
  /** The pack code, for example `np-au`. */
  id: z.string(),
  version: z.string(),
  reviewStatus: z.enum(['draft', 'released']),
  /** `YYYY-MM-DD`. Null when the pack named none. */
  nextReviewOn: z.nullable(z.string()),
});

/** One AI suggestion. Poll while `queued`. Never sent by itself: staff edit it and press send. */
export const InboxSuggestionSchema = z.object({
  id: z.string(),
  kind: z.enum(INBOX_SUGGESTION_KINDS),
  status: z.enum(INBOX_SUGGESTION_STATUSES),
  outcome: z.nullable(z.enum(INBOX_SUGGESTION_OUTCOMES)),
  /** AI-produced, except the fixed referral sentence. Personal. Null until ready. */
  text: z.nullable(z.string()),
  declineReason: z.nullable(z.enum(INBOX_SUGGESTION_DECLINE_REASONS)),
  /** The conversation held text addressed to an AI; it was not followed. */
  instructionsFound: z.boolean(),
  failure: z.nullable(z.enum(INBOX_SUGGESTION_FAILURES)),
  /** The packs a reply draft was grounded in. Empty for a summary, or a draft with no destination. */
  packs: z.array(InboxSuggestionPackSchema),
  /** Always true: the screen marks the text as AI-produced. */
  aiProduced: z.literal(true),
  createdAt: z.string(),
});

export type InboxSuggestion = z.infer<typeof InboxSuggestionSchema>;

export const RequestSuggestionResultSchema = z.object({
  suggestionId: z.string(),
  status: z.enum(INBOX_SUGGESTION_STATUSES),
});
