import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Role } from '@aos/shared';
import { deriveFieldKey } from '../../platform/field-encryption';
import { auditActionsOf } from '../../test/fake-tenant';
import {
  actorAs,
  call,
  describeRouteContracts,
  fakeWithMember,
  ME,
  OTHER_MEMBER,
  RECORD,
  type Fake,
  supportInOrg,
} from '../../test/route-contract';
import { SYNTHETIC } from '../../test/synthetic';
import { createFakeWhatsAppGateway } from './fake-whatsapp-gateway';
import { messagingRoutes } from './index';
import { PENDING_META_ID_PREFIX } from './send.service';
import { deriveWhatsAppTokenKey } from './whatsapp-token';

const NOW = new Date('2026-12-09T06:00:00.000Z');
const HOUR_MS = 3_600_000;
const CHANNEL = '777777777777777777777777';
const STUDENT = '888888888888888888888888';
const TEMPLATE = '999999999999999999999999';
const MESSAGE = '555555555555555555555555';
const SUGGESTION = '444444444444444444444444';
const WABA = '300000000000003';
const PORTAL_ORIGIN = 'http://localhost:5174';
const BASE = `/inbox/conversations/${RECORD}`;

const routes = messagingRoutes({
  setup: {
    mode: 'fake',
    gateway: createFakeWhatsAppGateway(),
    appSecret: 'synthetic-app-secret-0000',
    verifyToken: 'synthetic-verify-token-0000',
    tokenKey: deriveWhatsAppTokenKey(randomBytes(32)),
    callbackOrigin: 'http://localhost:4000',
    redirectUri: 'http://localhost:5173/settings/whatsapp/callback',
  },
  fieldKey: deriveFieldKey(randomBytes(32)),
  clock: () => NOW,
  portalOrigin: PORTAL_ORIGIN,
  ai: undefined,
});

const noPortalRoutes = messagingRoutes({
  setup: { mode: 'off' },
  fieldKey: deriveFieldKey(randomBytes(32)),
  clock: () => NOW,
});

const PARAMS_ECHO = {
  url: `/inbox/conversations/${SYNTHETIC.passportNumber}`,
  echo: SYNTHETIC.passportNumber,
};

describeRouteContracts(routes, [
  {
    name: 'GET /inbox/held-messages',
    method: 'GET',
    url: '/inbox/held-messages',
    action: 'inbox.reply',
    invalid: {
      url: `/inbox/held-messages?cursor=${SYNTHETIC.passportNumber}`,
      echo: SYNTHETIC.passportNumber,
    },
  },
  {
    name: 'POST held send',
    method: 'POST',
    url: `/inbox/held-messages/${MESSAGE}/send`,
    action: 'inbox.reply',
    invalid: {
      url: `/inbox/held-messages/${SYNTHETIC.passportNumber}/send`,
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
  {
    name: 'POST held cancel',
    method: 'POST',
    url: `/inbox/held-messages/${MESSAGE}/cancel`,
    action: 'inbox.reply',
    invalid: {
      url: `/inbox/held-messages/${SYNTHETIC.passportNumber}/cancel`,
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
  {
    name: 'GET /inbox/conversations',
    method: 'GET',
    url: '/inbox/conversations',
    action: 'inbox.read',
    invalid: {
      url: `/inbox/conversations?view=${SYNTHETIC.passportNumber}`,
      echo: SYNTHETIC.passportNumber,
    },
  },
  {
    name: 'POST /inbox/conversations/search',
    method: 'POST',
    url: '/inbox/conversations/search',
    action: 'inbox.read',
    body: { text: SYNTHETIC.studentName },
    invalid: {
      body: { text: SYNTHETIC.studentName, status: SYNTHETIC.passportNumber },
      echo: SYNTHETIC.passportNumber,
    },
  },
  {
    name: 'GET one conversation',
    method: 'GET',
    url: BASE,
    action: 'inbox.read',
    invalid: PARAMS_ECHO,
    readsRecord: true,
  },
  {
    name: 'GET messages',
    method: 'GET',
    url: `${BASE}/messages`,
    action: 'inbox.read',
    invalid: {
      url: `${BASE}/messages?cursor=${SYNTHETIC.passportNumber}`,
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
  {
    name: 'GET notes',
    method: 'GET',
    url: `${BASE}/notes`,
    action: 'inbox.read',
    invalid: {
      url: `${BASE}/notes?cursor=${SYNTHETIC.passportNumber}`,
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
  {
    name: 'POST read',
    method: 'POST',
    url: `${BASE}/read`,
    action: 'inbox.read',
    invalid: {
      url: `/inbox/conversations/${SYNTHETIC.passportNumber}/read`,
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
  {
    name: 'POST messages',
    method: 'POST',
    url: `${BASE}/messages`,
    action: 'inbox.reply',
    body: { kind: 'text', text: 'Synthetic reply' },
    invalid: {
      body: { kind: 'text', text: 'Synthetic reply', extra: SYNTHETIC.passportNumber },
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
  {
    name: 'POST upload-link',
    method: 'POST',
    url: `${BASE}/upload-link`,
    action: 'inbox.reply',
    invalid: {
      url: `/inbox/conversations/${SYNTHETIC.passportNumber}/upload-link`,
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
  {
    name: 'GET templates',
    method: 'GET',
    url: `${BASE}/templates`,
    action: 'inbox.reply',
    invalid: {
      url: `/inbox/conversations/${SYNTHETIC.passportNumber}/templates`,
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
  {
    name: 'POST assign',
    method: 'POST',
    url: `${BASE}/assign`,
    action: 'inbox.assign',
    body: { memberId: null },
    invalid: { body: { memberId: SYNTHETIC.passportNumber }, echo: SYNTHETIC.passportNumber },
    readsRecord: true,
  },
  {
    name: 'POST document-handled',
    method: 'POST',
    url: `${BASE}/document-handled`,
    action: 'inbox.reply',
    body: { reason: 'already_uploaded' },
    invalid: { body: { reason: SYNTHETIC.passportNumber }, echo: SYNTHETIC.passportNumber },
    readsRecord: true,
  },
  {
    name: 'POST notes',
    method: 'POST',
    url: `${BASE}/notes`,
    action: 'inbox.note',
    body: { text: 'Synthetic note' },
    invalid: {
      body: { text: 'Synthetic note', extra: SYNTHETIC.passportNumber },
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
  {
    name: 'POST link',
    method: 'POST',
    url: `${BASE}/link`,
    action: 'inbox.update',
    body: { kind: 'none' },
    invalid: {
      body: { kind: 'student', studentId: SYNTHETIC.passportNumber },
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
  {
    name: 'POST opt-in',
    method: 'POST',
    url: `${BASE}/opt-in`,
    action: 'inbox.update',
    body: { source: 'in_person' },
    invalid: { body: { source: SYNTHETIC.passportNumber }, echo: SYNTHETIC.passportNumber },
    readsRecord: true,
  },
  {
    name: 'POST opt-out',
    method: 'POST',
    url: `${BASE}/opt-out`,
    action: 'inbox.update',
    invalid: {
      url: `/inbox/conversations/${SYNTHETIC.passportNumber}/opt-out`,
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
  {
    name: 'POST close',
    method: 'POST',
    url: `${BASE}/close`,
    action: 'inbox.update',
    invalid: {
      url: `/inbox/conversations/${SYNTHETIC.passportNumber}/close`,
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
  {
    name: 'POST reopen',
    method: 'POST',
    url: `${BASE}/reopen`,
    action: 'inbox.update',
    invalid: {
      url: `/inbox/conversations/${SYNTHETIC.passportNumber}/reopen`,
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
  {
    name: 'POST suggestions',
    method: 'POST',
    url: `${BASE}/suggestions`,
    action: 'inbox.suggest',
    body: { kind: 'reply' },
    invalid: { body: { kind: SYNTHETIC.passportNumber }, echo: SYNTHETIC.passportNumber },
    readsRecord: true,
  },
  {
    name: 'GET one suggestion',
    method: 'GET',
    url: `${BASE}/suggestions/${SUGGESTION}`,
    action: 'inbox.suggest',
    invalid: {
      url: `${BASE}/suggestions/${SYNTHETIC.passportNumber}`,
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
  {
    name: 'POST template sync',
    method: 'POST',
    url: '/settings/whatsapp/templates/sync',
    action: 'whatsapp.manage',
    body: { channelAccountId: CHANNEL },
    invalid: {
      body: { channelAccountId: SYNTHETIC.passportNumber },
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
  {
    name: 'GET template sync',
    method: 'GET',
    url: `/settings/whatsapp/templates/sync/${CHANNEL}`,
    action: 'whatsapp.read',
    invalid: {
      url: `/settings/whatsapp/templates/sync/${SYNTHETIC.passportNumber}`,
      echo: SYNTHETIC.passportNumber,
    },
    readsRecord: true,
  },
]);

interface ConversationOptions {
  lastInboundAt?: Date | null;
  optInAt?: Date | null;
  studentId?: string | null;
  assignedMemberId?: string | null;
  channelStatus?: 'connected' | 'disconnected';
}

/** A fake holding one visible conversation on a connected number. */
function withConversation(options: ConversationOptions = {}): Fake {
  const fake = fakeWithMember();
  const core = {
    id: RECORD,
    channelAccountId: CHANNEL,
    contactWaId: '0009800000001',
    leadId: null,
    studentId: options.studentId === undefined ? null : options.studentId,
    assignedMemberId: options.assignedMemberId ?? null,
    lastInboundAt:
      options.lastInboundAt === undefined
        ? new Date(NOW.getTime() - HOUR_MS)
        : options.lastInboundAt,
    optInAt: options.optInAt ?? null,
    status: 'open',
  };
  fake.tenant.conversation?.findFirst?.mockResolvedValue(core);
  fake.tenant.conversation?.findUniqueOrThrow?.mockResolvedValue({
    ...core,
    contactPhone: SYNTHETIC.phone,
    profileName: SYNTHETIC.studentName,
    unreadCount: 2,
    lastMessageAt: NOW,
    documentReceived: true,
    lastInboundType: 'audio',
    awaitingReply: true,
    optInHistory: [
      {
        kind: 'opt_in',
        source: 'paper_form',
        agreedAt: NOW,
        recordedByMemberId: ME,
        recordedAt: NOW,
      },
      {
        kind: 'opt_out',
        source: null,
        agreedAt: null,
        recordedByMemberId: ME,
        recordedAt: NOW,
      },
    ],
    optInSource: null,
    optInRecordedByMemberId: null,
    createdAt: NOW,
    secretInternalField: 'must-not-leave',
  });
  const channel = {
    id: CHANNEL,
    wabaId: WABA,
    displayNumber: '+000 0000 0000',
    status: options.channelStatus ?? 'connected',
  };
  fake.tenant.channelAccount?.findUniqueOrThrow?.mockResolvedValue(channel);
  fake.tenant.channelAccount?.findUnique?.mockResolvedValue(channel);
  fake.tenant.job?.create?.mockResolvedValue({ id: SUGGESTION });
  fake.tenant.message?.create?.mockImplementation((args: { data: Record<string, unknown> }) =>
    Promise.resolve({
      id: MESSAGE,
      direction: 'outbound',
      type: args.data.type,
      text: args.data.text,
      templateName: args.data.templateName,
      templateLanguage: args.data.templateLanguage,
      sentAt: NOW,
      deliveryState: 'queued',
      deliveryErrorCode: null,
      sendFailureCode: null,
      sentByMemberId: ME,
      mediaMimeType: null,
      mediaSizeBytes: null,
      metaMessageId: args.data.metaMessageId,
    }),
  );
  return fake;
}

function createdMessage(fake: Fake) {
  return fake.tenant.message?.create?.mock.calls[0]?.[0] as { data: Record<string, unknown> };
}

function queuedJobKinds(fake: Fake): string[] {
  return (fake.tenant.job?.create?.mock.calls ?? []).map(
    (args: unknown[]) => (args[0] as { data: { kind: string } }).data.kind,
  );
}

describe('GET one conversation', () => {
  it('returns the window computed now, what can be sent, and only schema fields', async () => {
    const fake = withConversation();
    const response = await call(routes, fake, actorAs('owner'), { method: 'GET', url: BASE });
    const body = response.json<Record<string, unknown>>();
    expect(body).toMatchObject({
      id: RECORD,
      window: { open: true, closesAt: '2026-12-10T05:00:00.000Z' },
      textAllowed: true,
      templatesAllowed: true,
      documentReceived: true,
      lastInboundType: 'audio',
      uploadLink: { available: false, blockedBy: 'not_linked_to_student' },
      assistance: { available: false, blockedBy: 'not_linked_to_student' },
      optIn: null,
    });
    expect(body.optInHistory).toEqual([
      expect.objectContaining({ kind: 'opt_out', source: null, recordedAt: NOW.toISOString() }),
      expect.objectContaining({ kind: 'opt_in', source: 'paper_form' }),
    ]);
    expect(response.body).not.toContain('must-not-leave');
    expect(response.body).not.toContain('0009800000001');
    expect(Object.keys(body)).not.toContain('contactWaId');
  });

  it('reports the window closed exactly 24 hours after the contact last wrote', async () => {
    const fake = withConversation({ lastInboundAt: new Date(NOW.getTime() - 24 * HOUR_MS) });
    const response = await call(routes, fake, actorAs('owner'), { method: 'GET', url: BASE });
    expect(response.json()).toMatchObject({
      window: { open: false },
      textAllowed: false,
      templatesAllowed: false,
    });
  });
});

describe('GET /inbox/conversations', () => {
  it('returns a cursor when there is another page, and names the linked student', async () => {
    const fake = fakeWithMember();
    const row = (id: string, minutesAgo: number) => ({
      id,
      status: 'open',
      contactPhone: SYNTHETIC.phone,
      profileName: null,
      leadId: null,
      studentId: STUDENT,
      assignedMemberId: null,
      unreadCount: 0,
      lastMessageAt: new Date(NOW.getTime() - minutesAgo * 60_000),
      lastInboundAt: null,
      documentReceived: false,
      lastInboundType: null,
      awaitingReply: false,
    });
    fake.tenant.conversation?.findMany?.mockResolvedValue([
      row('111111111111111111111111', 1),
      row('222222222222222222222222', 2),
    ]);
    fake.tenant.student?.findMany?.mockResolvedValue([
      { id: STUDENT, fullName: SYNTHETIC.studentName },
    ]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/inbox/conversations?limit=1',
    });
    const body = response.json<{ items: { link: unknown }[]; nextCursor: string }>();
    expect(body.items).toHaveLength(1);
    expect(body.items[0]?.link).toEqual({
      kind: 'student',
      id: STUDENT,
      name: SYNTHETIC.studentName,
    });
    expect(body.nextCursor).toBe(`${String(NOW.getTime() - 60_000)}_111111111111111111111111`);
  });

  it('filters "mine" to conversations assigned to the person', async () => {
    const fake = fakeWithMember();
    await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/inbox/conversations?view=mine&status=closed',
    });
    const where = (fake.tenant.conversation?.findMany?.mock.calls[0]?.[0] as { where: unknown })
      .where;
    expect(where).toEqual({ AND: [{ status: 'closed' }, { assignedMemberId: ME }, {}] });
  });

  it('lists open conversations waiting for a reply, the longest wait first', async () => {
    const fake = fakeWithMember();
    await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/inbox/conversations?view=needs_reply&status=closed',
    });
    const args = fake.tenant.conversation?.findMany?.mock.calls[0]?.[0] as {
      where: unknown;
      orderBy: unknown;
    };
    expect(args.where).toEqual({ AND: [{ status: 'open' }, { awaitingReply: true }, {}] });
    expect(args.orderBy).toEqual([{ lastInboundAt: 'asc' }, { id: 'asc' }]);
  });

  it('pages the needs-reply view forward from the cursor’s wait time', async () => {
    const fake = fakeWithMember();
    const at = NOW.getTime() - HOUR_MS;
    await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: `/inbox/conversations?view=needs_reply&cursor=${String(at)}_${RECORD}`,
    });
    const where = (fake.tenant.conversation?.findMany?.mock.calls[0]?.[0] as { where: unknown })
      .where;
    expect(where).toEqual({
      AND: [
        { status: 'open' },
        { awaitingReply: true },
        {},
        {
          OR: [
            { lastInboundAt: { gt: new Date(at) } },
            { lastInboundAt: new Date(at), id: { gt: RECORD } },
          ],
        },
      ],
    });
  });
});

describe('POST /inbox/conversations/search', () => {
  function searchedWhere(fake: Fake): unknown {
    return (fake.tenant.conversation?.findMany?.mock.calls[0]?.[0] as { where: unknown }).where;
  }

  it('matches the profile name as literal text and the number by its digits, within scope', async () => {
    const fake = fakeWithMember();
    await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: '/inbox/conversations/search',
      body: { text: '+977 98.*' },
    });
    const where = JSON.stringify(searchedWhere(fake));
    expect(where).toContain(JSON.stringify({ contactWaId: { contains: '97798' } }));
    expect(where).toContain(String.raw`+977 98\\.\\*`);
    // A counsellor's scope: the conversations they are assigned or whose student they counsel.
    expect(where).toContain('assignedMemberId');
  });

  it('does not match numbers on fewer than four digits', async () => {
    const fake = fakeWithMember();
    await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: '/inbox/conversations/search',
      body: { text: 'Synthetic 12' },
    });
    expect(JSON.stringify(searchedWhere(fake))).not.toContain('contactWaId');
  });

  it('audits the search and never stores the text in the event', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, actorAs('front_desk'), {
      method: 'POST',
      url: '/inbox/conversations/search',
      body: { text: SYNTHETIC.studentName },
    });
    expect(response.statusCode).toBe(200);
    expect(auditActionsOf(fake.tenant)).toEqual(['conversation.search']);
    expect(JSON.stringify(fake.tenant.auditEvent?.create?.mock.calls)).not.toContain(
      SYNTHETIC.studentName,
    );
  });
});

describe('POST read', () => {
  it('sets the unread count to zero and audits it', async () => {
    const fake = withConversation();
    const response = await call(routes, fake, actorAs('front_desk'), {
      method: 'POST',
      url: `${BASE}/read`,
    });
    expect(response.json()).toEqual({ conversationId: RECORD });
    expect(fake.tenant.conversation?.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { unreadCount: 0 } }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['conversation.mark_read']);
  });
});

describe('POST messages', () => {
  it('clears the waiting-for-reply flag when staff send', async () => {
    const fake = withConversation();
    await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `${BASE}/messages`,
      body: { kind: 'text', text: 'Synthetic reply' },
    });
    const updates = (fake.tenant.conversation?.update?.mock.calls ?? []).map(
      (args: unknown[]) => (args[0] as { data: Record<string, unknown> }).data,
    );
    expect(updates).toContainEqual(expect.objectContaining({ awaitingReply: false }));
  });

  it('saves text as queued, queues the send job and audits, without Meta’s placeholder ID', async () => {
    const fake = withConversation();
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `${BASE}/messages`,
      body: { kind: 'text', text: 'Synthetic reply' },
    });
    expect(response.json()).toMatchObject({
      id: MESSAGE,
      text: 'Synthetic reply',
      deliveryState: 'queued',
      failure: null,
    });
    expect(response.body).not.toContain(PENDING_META_ID_PREFIX);
    expect(createdMessage(fake).data).toMatchObject({
      deliveryState: 'queued',
      sentByMemberId: ME,
    });
    expect(queuedJobKinds(fake)).toEqual(['whatsapp.send']);
    expect(auditActionsOf(fake.tenant)).toEqual(['whatsapp_message.send']);
  });

  it('records the suggestion a text came from, on the message and in the audit log', async () => {
    const fake = withConversation();
    fake.tenant.inboxSuggestion?.findFirst?.mockResolvedValue({
      id: SUGGESTION,
      kind: 'reply',
      status: 'ready',
      outcome: 'reply',
    });
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `${BASE}/messages`,
      body: { kind: 'text', text: 'Synthetic edited draft', fromSuggestionId: SUGGESTION },
    });
    expect(response.statusCode).toBe(200);
    expect(fake.tenant.inboxSuggestion?.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: SUGGESTION, conversationId: RECORD } }),
    );
    expect(createdMessage(fake).data).toMatchObject({ fromSuggestionId: SUGGESTION });
    expect(auditActionsOf(fake.tenant)).toEqual([
      'inbox_suggestion.sent_from',
      'whatsapp_message.send',
    ]);
  });

  it('answers not_found for a suggestion of another conversation or organisation', async () => {
    const fake = withConversation();
    fake.tenant.inboxSuggestion?.findFirst?.mockResolvedValue(null);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `${BASE}/messages`,
      body: { kind: 'text', text: 'Synthetic reply', fromSuggestionId: SUGGESTION },
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(fake.tenant.message?.create).not.toHaveBeenCalled();
  });

  it.each([
    ['a summary', { kind: 'summary', status: 'ready', outcome: 'summary' }],
    ['a reply still queued', { kind: 'reply', status: 'queued', outcome: null }],
    ['a declined reply', { kind: 'reply', status: 'ready', outcome: 'declined' }],
  ])('refuses %s as the source of a text', async (_case, row) => {
    const fake = withConversation();
    fake.tenant.inboxSuggestion?.findFirst?.mockResolvedValue({ id: SUGGESTION, ...row });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `${BASE}/messages`,
      body: { kind: 'text', text: 'Synthetic reply', fromSuggestionId: SUGGESTION },
    });
    expect(response.json()).toMatchObject({
      error: { code: 'invalid_input', issues: [{ path: 'body.fromSuggestionId' }] },
    });
    expect(fake.tenant.message?.create).not.toHaveBeenCalled();
  });

  it('refuses text once the 24-hour window has closed', async () => {
    const fake = withConversation({ lastInboundAt: new Date(NOW.getTime() - 24 * HOUR_MS) });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `${BASE}/messages`,
      body: { kind: 'text', text: 'Synthetic reply' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'whatsapp_window_closed' } });
    expect(fake.tenant.message?.create).not.toHaveBeenCalled();
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('refuses text when the contact has never written', async () => {
    const fake = withConversation({ lastInboundAt: null });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `${BASE}/messages`,
      body: { kind: 'text', text: 'Synthetic reply' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'whatsapp_window_closed' } });
  });

  it('refuses any send on a disconnected number', async () => {
    const fake = withConversation({ channelStatus: 'disconnected' });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `${BASE}/messages`,
      body: { kind: 'text', text: 'Synthetic reply' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  describe('a template', () => {
    function withTemplate(options: ConversationOptions, template: Record<string, unknown> = {}) {
      const fake = withConversation(options);
      fake.tenant.messageTemplate?.findUnique?.mockResolvedValue({
        id: TEMPLATE,
        wabaId: WABA,
        name: 'synthetic_follow_up',
        language: 'en_US',
        status: 'approved',
        bodyText: 'Hello {{1}}, this is a synthetic follow-up.',
        parameterCount: 1,
        ...template,
      });
      return fake;
    }
    const send = (fake: Fake, parameters: string[] = ['Synthetic']) =>
      call(routes, fake, actorAs('owner'), {
        method: 'POST',
        url: `${BASE}/messages`,
        body: { kind: 'template', templateId: TEMPLATE, parameters },
      });
    const closed = { lastInboundAt: new Date(NOW.getTime() - 25 * HOUR_MS) };

    it('sends outside the window with opt-in recorded, with its body filled in', async () => {
      const fake = withTemplate({ ...closed, optInAt: new Date('2026-12-01T00:00:00.000Z') });
      const response = await send(fake);
      expect(response.json()).toMatchObject({
        text: 'Hello Synthetic, this is a synthetic follow-up.',
        template: { name: 'synthetic_follow_up', language: 'en_US' },
      });
      expect(createdMessage(fake).data).toMatchObject({ templateParameters: ['Synthetic'] });
    });

    it('sends inside the window without opt-in', async () => {
      const response = await send(withTemplate({}));
      expect(response.statusCode).toBe(200);
    });

    it('refuses outside the window without opt-in', async () => {
      const response = await send(withTemplate(closed));
      expect(response.json()).toMatchObject({ error: { code: 'whatsapp_opt_in_missing' } });
    });

    it('refuses a template Meta has not approved', async () => {
      const response = await send(withTemplate({}, { status: 'pending' }));
      expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    });

    it('refuses the wrong number of variables, without echoing them', async () => {
      const response = await send(withTemplate({}), [SYNTHETIC.studentName, 'Second']);
      expect(response.json()).toMatchObject({
        error: { code: 'invalid_input', issues: [{ path: 'body.parameters' }] },
      });
      expect(response.body).not.toContain(SYNTHETIC.studentName);
    });

    it('answers not_found for a template of another number’s account', async () => {
      const response = await send(withTemplate({}, { wabaId: '300000000000999' }));
      expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    });
  });
});

describe('POST upload-link', () => {
  const post = (fake: Fake, routeList = routes) =>
    call(routeList, fake, actorAs('owner'), { method: 'POST', url: `${BASE}/upload-link` });

  it('sends the portal sign-in link, clears the document-received flag and audits', async () => {
    const fake = withConversation({ studentId: STUDENT });
    fake.tenant.portalAccount?.findFirst?.mockResolvedValue({ id: OTHER_MEMBER });
    const response = await post(fake);
    expect(response.json<{ text: string }>().text).toMatch(
      new RegExp(
        `^Thank you\\. Please upload it in your student portal so we can check it: ${PORTAL_ORIGIN}/sign-in/`,
      ),
    );
    expect(fake.tenant.conversation?.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { documentReceived: false } }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['whatsapp_message.upload_link']);
  });

  it.each([
    ['not linked to a student', {}, true, 'whatsapp_not_linked_to_student'],
    ['a student with no portal account', { studentId: STUDENT }, false, 'portal_account_missing'],
    [
      'a closed window',
      { studentId: STUDENT, lastInboundAt: new Date(NOW.getTime() - 24 * HOUR_MS) },
      true,
      'whatsapp_window_closed',
    ],
  ] as const)('refuses for %s', async (_label, options, hasAccount, code) => {
    const fake = withConversation(options);
    if (hasAccount) fake.tenant.portalAccount?.findFirst?.mockResolvedValue({ id: OTHER_MEMBER });
    const response = await post(fake);
    expect(response.json()).toMatchObject({ error: { code } });
    expect(fake.tenant.message?.create).not.toHaveBeenCalled();
  });

  it('answers unavailable when the portal is off', async () => {
    const fake = withConversation({ studentId: STUDENT });
    const response = await post(fake, noPortalRoutes);
    expect(response.json()).toMatchObject({ error: { code: 'unavailable' } });
  });
});

describe('GET templates', () => {
  it('lists this number’s templates and whether one may be sent now', async () => {
    const fake = withConversation();
    fake.tenant.messageTemplate?.findMany?.mockResolvedValue([
      {
        id: TEMPLATE,
        name: 'synthetic_follow_up',
        language: 'en_US',
        category: 'utility',
        status: 'approved',
        bodyText: 'Hello {{1}}',
        parameterCount: 1,
        wordingWarning: ['inducement', 'not-a-category'],
        syncedAt: NOW,
      },
    ]);
    const response = await call(routes, fake, actorAs('front_desk'), {
      method: 'GET',
      url: `${BASE}/templates`,
    });
    expect(response.json()).toEqual({
      items: [
        {
          id: TEMPLATE,
          name: 'synthetic_follow_up',
          language: 'en_US',
          category: 'utility',
          status: 'approved',
          bodyText: 'Hello {{1}}',
          parameterCount: 1,
          wordingWarning: ['inducement'],
          syncedAt: NOW.toISOString(),
        },
      ],
      templatesAllowed: true,
    });
  });
});

describe('POST assign', () => {
  const assign = (fake: Fake, role: Role, memberId: string | null) =>
    call(routes, fake, actorAs(role), {
      method: 'POST',
      url: `${BASE}/assign`,
      body: { memberId },
    });

  it('lets a counsellor take an unassigned conversation, and audits it', async () => {
    const fake = withConversation();
    const response = await assign(fake, 'counsellor', ME);
    expect(response.json()).toEqual({ conversationId: RECORD });
    expect(auditActionsOf(fake.tenant)).toEqual(['conversation.assign']);
  });

  it('refuses a counsellor taking a conversation someone holds', async () => {
    const fake = withConversation({ assignedMemberId: OTHER_MEMBER });
    const response = await assign(fake, 'counsellor', ME);
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });

  it('refuses a counsellor assigning someone else', async () => {
    const response = await assign(withConversation(), 'counsellor', OTHER_MEMBER);
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });

  it('answers conflict when another counsellor took it at the same moment', async () => {
    const fake = withConversation();
    fake.tenant.conversation?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await assign(fake, 'counsellor', ME);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('lets a branch manager assign an active colleague who works the inbox', async () => {
    const fake = withConversation({ assignedMemberId: ME });
    fake.tenant.membership?.findUnique?.mockResolvedValue({
      id: OTHER_MEMBER,
      role: 'counsellor',
      status: 'active',
      branchIds: [],
    });
    const response = await assign(fake, 'branch_manager', OTHER_MEMBER);
    expect(response.statusCode).toBe(200);
    expect(fake.tenant.conversation?.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { assignedMemberId: OTHER_MEMBER } }),
    );
  });

  it.each(['finance', 'documentation_officer'] as const)(
    'refuses to assign to a %s, whose role is not assigned conversations',
    async (role) => {
      const fake = withConversation();
      fake.tenant.membership?.findUnique?.mockResolvedValue({
        id: OTHER_MEMBER,
        role,
        status: 'active',
        branchIds: [],
      });
      const response = await assign(fake, 'owner', OTHER_MEMBER);
      expect(response.json()).toMatchObject({ error: { code: 'invalid_input' } });
    },
  );

  it('answers not_found for a colleague who is not an active member here', async () => {
    const response = await assign(withConversation(), 'owner', OTHER_MEMBER);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('a documentation officer', () => {
  it('reads a conversation linked to a student in their office', async () => {
    const fake = withConversation({ studentId: STUDENT });
    fake.tenant.student?.findMany?.mockResolvedValue([{ id: STUDENT }]);
    const response = await call(routes, fake, actorAs('documentation_officer'), {
      method: 'GET',
      url: BASE,
    });
    expect(response.statusCode).toBe(200);
    const where = (fake.tenant.conversation?.findFirst?.mock.calls[0]?.[0] as { where: unknown })
      .where;
    expect(where).toEqual({ AND: [{ id: RECORD }, { studentId: { in: [STUDENT] } }] });
  });

  it('adds a note and replies, but may not link, record opt-in, close or assign', async () => {
    const asOfficer = (url: string, body?: unknown) =>
      call(routes, withConversation({ studentId: STUDENT }), actorAs('documentation_officer'), {
        method: 'POST',
        url: `${BASE}/${url}`,
        ...(body === undefined ? {} : { body }),
      });
    const refused = await Promise.all([
      asOfficer('link', { kind: 'none' }),
      asOfficer('opt-in', { source: 'in_person' }),
      asOfficer('close'),
      asOfficer('assign', { memberId: null }),
    ]);
    expect(
      refused.map((response) => response.json<{ error: { code: string } }>().error.code),
    ).toEqual(['forbidden', 'forbidden', 'forbidden', 'forbidden']);
  });
});

describe('POST document-handled', () => {
  const handled = (fake: Fake, body: unknown, role: Role = 'counsellor') =>
    call(routes, fake, actorAs(role), {
      method: 'POST',
      url: `${BASE}/document-handled`,
      body,
    });

  it('clears the document flag with the reason, who and when, and audits it', async () => {
    const fake = withConversation();
    fake.tenant.conversation?.updateMany?.mockResolvedValue({ count: 1 });
    const response = await handled(fake, { reason: 'not_evidence' });
    expect(response.json()).toEqual({ conversationId: RECORD });
    expect(fake.tenant.conversation?.updateMany).toHaveBeenCalledWith({
      where: { id: RECORD, documentReceived: true },
      data: {
        documentReceived: false,
        documentHandledReason: 'not_evidence',
        documentHandledByMemberId: ME,
        documentHandledAt: NOW,
      },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['conversation.document_handled']);
  });

  it('accepts no reason', async () => {
    const fake = withConversation();
    fake.tenant.conversation?.updateMany?.mockResolvedValue({ count: 1 });
    await handled(fake, {});
    const update = fake.tenant.conversation?.updateMany?.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(update.data.documentHandledReason).toBeNull();
  });

  it('lets a documentation officer clear it on their student’s conversation', async () => {
    const fake = withConversation({ studentId: STUDENT });
    fake.tenant.student?.findMany?.mockResolvedValue([{ id: STUDENT }]);
    fake.tenant.conversation?.updateMany?.mockResolvedValue({ count: 1 });
    const response = await handled(fake, {}, 'documentation_officer');
    expect(response.statusCode).toBe(200);
  });

  it('answers conflict when no document is waiting', async () => {
    const fake = withConversation();
    fake.tenant.conversation?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await handled(fake, {});
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });
});

describe('POST notes', () => {
  it('stores the note under the author and audits it', async () => {
    const fake = withConversation();
    fake.tenant.conversationNote?.create?.mockResolvedValue({
      id: OTHER_MEMBER,
      text: 'Synthetic note',
      authorMemberId: ME,
      createdAt: NOW,
    });
    const response = await call(routes, fake, actorAs('front_desk'), {
      method: 'POST',
      url: `${BASE}/notes`,
      body: { text: 'Synthetic note' },
    });
    expect(response.json()).toMatchObject({ id: OTHER_MEMBER, text: 'Synthetic note' });
    expect(auditActionsOf(fake.tenant)).toEqual(['conversation_note.create']);
  });
});

describe('POST link', () => {
  it('links to a student the person may see, bringing its lead, and audits it', async () => {
    const fake = withConversation();
    fake.tenant.student?.findFirst?.mockResolvedValue({ id: STUDENT, leadId: OTHER_MEMBER });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `${BASE}/link`,
      body: { kind: 'student', studentId: STUDENT },
    });
    expect(response.statusCode).toBe(200);
    expect(fake.tenant.conversation?.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { studentId: STUDENT, leadId: OTHER_MEMBER } }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['conversation.link']);
  });

  it.each([
    ['a student', { kind: 'student', studentId: STUDENT }],
    ['a lead', { kind: 'lead', leadId: STUDENT }],
  ])('answers not_found for %s it cannot load, as for another organisation', async (_l, body) => {
    const fake = withConversation();
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `${BASE}/link`,
      body,
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(fake.tenant.conversation?.update).not.toHaveBeenCalled();
  });
});

describe('POST opt-in and opt-out', () => {
  it('records the source, the time and who recorded it, and audits it', async () => {
    const fake = withConversation();
    const response = await call(routes, fake, actorAs('front_desk'), {
      method: 'POST',
      url: `${BASE}/opt-in`,
      body: { source: 'paper_form', agreedAt: '2026-12-01T00:00:00.000Z' },
    });
    expect(response.statusCode).toBe(200);
    expect(fake.tenant.conversation?.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          optInAt: new Date('2026-12-01T00:00:00.000Z'),
          optInSource: 'paper_form',
          optInRecordedByMemberId: ME,
          optInHistory: {
            push: {
              kind: 'opt_in',
              source: 'paper_form',
              agreedAt: new Date('2026-12-01T00:00:00.000Z'),
              recordedByMemberId: ME,
              recordedAt: NOW,
            },
          },
        },
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['conversation.opt_in']);
  });

  it('refuses an opt-in time later than now', async () => {
    const response = await call(routes, withConversation(), actorAs('owner'), {
      method: 'POST',
      url: `${BASE}/opt-in`,
      body: { source: 'in_person', agreedAt: '2026-12-09T07:00:00.000Z' },
    });
    expect(response.json()).toMatchObject({
      error: { code: 'invalid_input', issues: [{ path: 'body.agreedAt' }] },
    });
  });

  it('ends a recorded opt-in, keeps who recorded it and how, appends to the history, and audits it', async () => {
    const fake = withConversation({ optInAt: NOW });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `${BASE}/opt-out`,
    });
    expect(response.statusCode).toBe(200);
    expect(fake.tenant.conversation?.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          optInAt: { unset: true },
          optInHistory: {
            push: {
              kind: 'opt_out',
              source: null,
              agreedAt: null,
              recordedByMemberId: ME,
              recordedAt: NOW,
            },
          },
        },
      }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['conversation.opt_out']);
  });

  it('answers conflict to an opt-out with no opt-in recorded', async () => {
    const response = await call(routes, withConversation(), actorAs('owner'), {
      method: 'POST',
      url: `${BASE}/opt-out`,
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });
});

describe('POST close and reopen', () => {
  it.each([
    ['close', 'conversation.close'],
    ['reopen', 'conversation.reopen'],
  ])('%s changes the status and audits it', async (path, action) => {
    const fake = withConversation();
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'POST',
      url: `${BASE}/${path}`,
    });
    expect(response.statusCode).toBe(200);
    expect(auditActionsOf(fake.tenant)).toEqual([action]);
  });

  it('answers conflict when it is already in that state', async () => {
    const fake = withConversation();
    fake.tenant.conversation?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `${BASE}/close`,
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });
});

describe('suggestions', () => {
  it('refuses a conversation not linked to a student', async () => {
    const response = await call(routes, withConversation(), actorAs('owner'), {
      method: 'POST',
      url: `${BASE}/suggestions`,
      body: { kind: 'reply' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'whatsapp_not_linked_to_student' } });
  });

  it('answers ai_unavailable when the server has no AI', async () => {
    const fake = withConversation({ studentId: STUDENT });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: `${BASE}/suggestions`,
      body: { kind: 'summary' },
    });
    expect(response.json()).toMatchObject({ error: { code: 'ai_unavailable' } });
    expect(fake.tenant.inboxSuggestion?.create).not.toHaveBeenCalled();
  });

  it('returns a stored suggestion marked AI-produced, with only schema fields', async () => {
    const fake = withConversation({ studentId: STUDENT });
    fake.tenant.inboxSuggestion?.findFirst?.mockResolvedValue({
      id: SUGGESTION,
      kind: 'reply',
      status: 'ready',
      outcome: 'reply',
      text: 'A synthetic draft.',
      declineReason: null,
      instructionsFound: false,
      failureCode: null,
      packVersions: [
        { code: 'np-au', version: '0.1.0', status: 'draft', nextReview: '2027-01-04' },
        { code: 'au', version: '0.1.0', status: 'unknown-state', nextReview: '' },
      ],
      createdAt: NOW,
      aiRunId: 'must-not-leave',
    });
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'GET',
      url: `${BASE}/suggestions/${SUGGESTION}`,
    });
    expect(response.json()).toEqual({
      id: SUGGESTION,
      kind: 'reply',
      status: 'ready',
      outcome: 'reply',
      text: 'A synthetic draft.',
      declineReason: null,
      instructionsFound: false,
      failure: null,
      packs: [
        { id: 'np-au', version: '0.1.0', reviewStatus: 'draft', nextReviewOn: '2027-01-04' },
        { id: 'au', version: '0.1.0', reviewStatus: 'draft', nextReviewOn: null },
      ],
      aiProduced: true,
      createdAt: NOW.toISOString(),
    });
  });
});

describe('a suggestion whose job gave up', () => {
  it('reads as failed and interrupted, so the screen stops polling', async () => {
    const fake = withConversation({ studentId: STUDENT });
    fake.tenant.inboxSuggestion?.findFirst?.mockResolvedValue({
      id: SUGGESTION,
      kind: 'summary',
      status: 'queued',
      outcome: null,
      text: null,
      declineReason: null,
      instructionsFound: false,
      failureCode: null,
      packVersions: [],
      createdAt: NOW,
    });
    fake.tenant.job?.findFirst?.mockResolvedValue({
      id: OTHER_MEMBER,
      status: 'failed',
      attempts: 2,
      lastErrorCode: 'internal',
    });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: `${BASE}/suggestions/${SUGGESTION}`,
    });
    expect(response.json()).toMatchObject({ status: 'failed', failure: 'interrupted' });
  });
});

describe('template sync', () => {
  it('queues one sync for a connected number and audits the request', async () => {
    const fake = withConversation();
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: '/settings/whatsapp/templates/sync',
      body: { channelAccountId: CHANNEL },
    });
    expect(response.json()).toMatchObject({ channelAccountId: CHANNEL, templateCount: 0 });
    expect(queuedJobKinds(fake)).toEqual(['whatsapp.template_sync']);
    expect(auditActionsOf(fake.tenant)).toEqual(['whatsapp.template_sync_request']);
  });

  it('answers conflict for a disconnected number', async () => {
    const fake = withConversation({ channelStatus: 'disconnected' });
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'POST',
      url: '/settings/whatsapp/templates/sync',
      body: { channelAccountId: CHANNEL },
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });
});

describe('/inbox/conversations/search in a support session', () => {
  it('runs, audited as support with the search event, without a membership', async () => {
    const fake = fakeWithMember();
    const response = await call(routes, fake, supportInOrg(), {
      method: 'POST',
      url: '/inbox/conversations/search',
      body: { text: SYNTHETIC.studentName },
    });
    expect(response.statusCode).toBe(200);
    expect(auditActionsOf(fake.tenant)).toEqual(['support.read', 'conversation.search']);
    expect(fake.tenant.membership?.findFirst).not.toHaveBeenCalled();
    expect(JSON.stringify(fake.tenant.auditEvent?.create?.mock.calls)).not.toContain(
      SYNTHETIC.studentName,
    );
  });
});

describe('held sends', () => {
  const HELD_AT = new Date(NOW.getTime() - 2 * HOUR_MS);

  function heldRow(overrides: Record<string, unknown> = {}) {
    return {
      id: MESSAGE,
      conversationId: RECORD,
      direction: 'outbound',
      type: 'text',
      text: 'Synthetic reply',
      templateName: null,
      templateLanguage: null,
      sentAt: HELD_AT,
      deliveryState: 'held',
      deliveryErrorCode: null,
      sendFailureCode: null,
      sentByMemberId: ME,
      mediaMimeType: null,
      mediaSizeBytes: null,
      metaMessageId: `${PENDING_META_ID_PREFIX}synthetic`,
      ...overrides,
    };
  }

  /** A conversation as the held list reads it: only what names the contact. */
  function heldConversation(overrides: Record<string, unknown> = {}) {
    return {
      id: RECORD,
      contactPhone: SYNTHETIC.phone,
      profileName: SYNTHETIC.studentName,
      leadId: null,
      studentId: null,
      ...overrides,
    };
  }

  function withHeld(
    options: Parameters<typeof withConversation>[0] = {},
    row: Record<string, unknown> = {},
  ): Fake {
    const fake = withConversation(options);
    fake.tenant.message?.findFirst?.mockResolvedValue(heldRow(row));
    fake.tenant.message?.updateMany?.mockResolvedValue({ count: 1 });
    return fake;
  }

  const send = (fake: Fake, role: Role = 'counsellor') =>
    call(routes, fake, actorAs(role), {
      method: 'POST',
      url: `/inbox/held-messages/${MESSAGE}/send`,
    });
  const cancel = (fake: Fake, role: Role = 'counsellor') =>
    call(routes, fake, actorAs(role), {
      method: 'POST',
      url: `/inbox/held-messages/${MESSAGE}/cancel`,
    });

  it('lists held sends in conversations the person may see, oldest first', async () => {
    const fake = withConversation();
    fake.tenant.message?.findMany?.mockResolvedValue([
      heldRow(),
      heldRow({ id: SUGGESTION, conversationId: STUDENT }),
    ]);
    fake.tenant.conversation?.findMany?.mockResolvedValue([heldConversation()]);
    const response = await call(routes, fake, actorAs('counsellor'), {
      method: 'GET',
      url: '/inbox/held-messages?limit=5',
    });
    expect(response.json()).toEqual({
      items: [
        {
          conversationId: RECORD,
          contactPhone: SYNTHETIC.phone,
          profileName: SYNTHETIC.studentName,
          link: null,
          message: expect.objectContaining({ id: MESSAGE, deliveryState: 'held' }) as unknown,
        },
      ],
      nextCursor: null,
    });
    expect(response.body).not.toContain(PENDING_META_ID_PREFIX);
    expect(fake.tenant.message?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { deliveryState: 'held', direction: 'outbound' },
        orderBy: { id: 'asc' },
        take: 6,
      }),
    );
  });

  it('names the contact as the conversation list does: the linked student, in one query', async () => {
    const fake = withConversation();
    fake.tenant.message?.findMany?.mockResolvedValue([heldRow(), heldRow({ id: SUGGESTION })]);
    fake.tenant.conversation?.findMany?.mockResolvedValue([
      heldConversation({ studentId: STUDENT, profileName: null }),
    ]);
    fake.tenant.student?.findMany?.mockResolvedValue([
      { id: STUDENT, fullName: SYNTHETIC.studentName },
    ]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/inbox/held-messages',
    });
    const body = response.json<{ items: { link: unknown; profileName: unknown }[] }>();
    expect(body.items.map((item) => item.link)).toEqual([
      { kind: 'student', id: STUDENT, name: SYNTHETIC.studentName },
      { kind: 'student', id: STUDENT, name: SYNTHETIC.studentName },
    ]);
    expect(body.items[0]?.profileName).toBeNull();
    expect(fake.tenant.student?.findMany).toHaveBeenCalledTimes(1);
    expect(fake.tenant.conversation?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: {
          id: true,
          contactPhone: true,
          profileName: true,
          leadId: true,
          studentId: true,
        },
      }),
    );
  });

  it('pages on with the last message’s ID', async () => {
    const fake = withConversation();
    fake.tenant.message?.findMany?.mockResolvedValue([heldRow(), heldRow({ id: SUGGESTION })]);
    fake.tenant.conversation?.findMany?.mockResolvedValue([heldConversation()]);
    const response = await call(routes, fake, actorAs('owner'), {
      method: 'GET',
      url: '/inbox/held-messages?limit=1',
    });
    expect(response.json()).toMatchObject({ nextCursor: MESSAGE });
  });

  it('sends a held text again inside the window: queued, a new send job, audited', async () => {
    const fake = withHeld();
    const response = await send(fake);
    expect(response.json()).toEqual({ messageId: MESSAGE, deliveryState: 'queued' });
    expect(fake.tenant.message?.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: MESSAGE, deliveryState: 'held' },
        data: expect.objectContaining({
          deliveryState: 'queued',
          sentAt: NOW,
          sentByMemberId: ME,
        }) as unknown,
      }),
    );
    expect(queuedJobKinds(fake)).toEqual(['whatsapp.send']);
    expect(auditActionsOf(fake.tenant)).toEqual(['whatsapp_message.send_held']);
  });

  it('refuses a held text once the 24-hour window has closed', async () => {
    const fake = withHeld({ lastInboundAt: new Date(NOW.getTime() - 25 * HOUR_MS) });
    const response = await send(fake);
    expect(response.json()).toMatchObject({ error: { code: 'whatsapp_window_closed' } });
    expect(fake.tenant.message?.updateMany).not.toHaveBeenCalled();
    expect(auditActionsOf(fake.tenant)).toEqual([]);
  });

  it('refuses a held template outside the window without an opt-in', async () => {
    const fake = withHeld(
      { lastInboundAt: new Date(NOW.getTime() - 25 * HOUR_MS) },
      { type: 'template', templateName: 'synthetic_follow_up', templateLanguage: 'en_US' },
    );
    fake.tenant.messageTemplate?.findFirst?.mockResolvedValue({ id: TEMPLATE });
    const response = await send(fake);
    expect(response.json()).toMatchObject({ error: { code: 'whatsapp_opt_in_missing' } });
  });

  it('sends a held template with an opt-in, while the template is still approved', async () => {
    const fake = withHeld(
      { lastInboundAt: null, optInAt: NOW },
      { type: 'template', templateName: 'synthetic_follow_up', templateLanguage: 'en_US' },
    );
    fake.tenant.messageTemplate?.findFirst?.mockResolvedValue({ id: TEMPLATE });
    const response = await send(fake);
    expect(response.statusCode).toBe(200);
    expect(fake.tenant.messageTemplate?.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          wabaId: WABA,
          name: 'synthetic_follow_up',
          language: 'en_US',
          status: 'approved',
        },
      }),
    );
  });

  it('refuses a held template that is no longer approved', async () => {
    const fake = withHeld(
      { optInAt: NOW },
      { type: 'template', templateName: 'synthetic_follow_up', templateLanguage: 'en_US' },
    );
    fake.tenant.messageTemplate?.findFirst?.mockResolvedValue(null);
    const response = await send(fake);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('refuses a held send on a disconnected number', async () => {
    const fake = withHeld({ channelStatus: 'disconnected' });
    const response = await send(fake);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('answers not_found for a held send in a conversation the person may not see', async () => {
    const fake = withHeld();
    fake.tenant.conversation?.findFirst?.mockResolvedValue(null);
    const response = await send(fake);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(fake.tenant.message?.updateMany).not.toHaveBeenCalled();
  });

  it('only loads a held outbound message', async () => {
    const fake = withHeld();
    await cancel(fake);
    expect(fake.tenant.message?.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: MESSAGE, direction: 'outbound', deliveryState: 'held' },
      }),
    );
  });

  it('cancels a held send, audited, and never queues it', async () => {
    const fake = withHeld();
    const response = await cancel(fake);
    expect(response.json()).toEqual({ messageId: MESSAGE, deliveryState: 'cancelled' });
    expect(fake.tenant.message?.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: MESSAGE, deliveryState: 'held' },
        data: { deliveryState: 'cancelled', deliveryUpdatedAt: NOW },
      }),
    );
    expect(queuedJobKinds(fake)).toEqual([]);
    expect(auditActionsOf(fake.tenant)).toEqual(['whatsapp_message.cancel_held']);
  });

  it('answers conflict when another person sent or cancelled it first', async () => {
    const fake = withHeld();
    fake.tenant.message?.updateMany?.mockResolvedValue({ count: 0 });
    const response = await cancel(fake);
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('refuses a held send while the organisation is suspended', async () => {
    const fake = withHeld();
    const response = await call(
      routes,
      fake,
      { ...actorAs('owner'), kind: 'member', organisationStatus: 'suspended' },
      { method: 'POST', url: `/inbox/held-messages/${MESSAGE}/send` },
    );
    expect(response.json()).toMatchObject({ error: { code: 'organisation_suspended' } });
  });

  it('refuses a support session', async () => {
    const fake = withHeld();
    const response = await call(routes, fake, supportInOrg(), {
      method: 'POST',
      url: `/inbox/held-messages/${MESSAGE}/cancel`,
    });
    expect(response.json()).toMatchObject({ error: { code: 'support_read_only' } });
  });
});
