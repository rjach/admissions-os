import { describe, expect, it, type Mock } from 'vitest';
import { SYSTEM_ACTOR_ID } from '../../platform/audit/audit';
import type { TenantTransaction } from '../../platform/db/database';
import { flexibleFakeDatabase } from '../../test/fake-tenant';
import { BRANCH, ORG } from '../../test/route-contract';
import { applyDeliveryStatuses, recordInboundMessages } from './inbound.service';
import type { InboundMessage, InboundStatus } from './webhook-payload';

const CHANNEL = { id: '111111111111111111111111', branchId: BRANCH };
const CONVERSATION = '222222222222222222222222';
const LEAD = '333333333333333333333333';
const STUDENT = '444444444444444444444444';
const OTHER_STUDENT = '555555555555555555555555';
const WA_ID = '0009800000001';
const KEY = '9800000001';
const NOW = new Date('2026-12-09T06:00:00.000Z');

function message(overrides: Partial<InboundMessage> = {}): InboundMessage {
  return {
    metaMessageId: 'wamid.1',
    fromWaId: WA_ID,
    profileName: 'Synthetic Student Zero',
    type: 'text',
    text: 'Synthetic hello',
    mediaMimeType: null,
    mediaSizeBytes: null,
    sentAt: '2026-12-09T05:00:00.000Z',
    ...overrides,
  };
}

interface Scenario {
  storedMessageIds?: string[];
  conversation?: { lastInboundAt: Date | null; lastMessageAt?: Date } | null;
  students?: string[];
  /** Students whose portal profile lists a sponsor with the sender's number. */
  sponsorOf?: string[];
  lead?: { id: string; studentId: string | null; ownerMemberId?: string | null } | null;
  /** The counsellor on each matched student. */
  counsellor?: string | null;
  /** Memberships that exist, with their role and status. */
  members?: { id: string; role: string; status: string }[];
}

function setUp(scenario: Scenario = {}) {
  const fake = flexibleFakeDatabase();
  const t = fake.tenant;
  const existingConversation = scenario.conversation
    ? [
        {
          id: CONVERSATION,
          contactWaId: WA_ID,
          lastInboundAt: scenario.conversation.lastInboundAt,
          lastMessageAt:
            scenario.conversation.lastMessageAt ?? new Date('2026-12-01T00:00:00.000Z'),
        },
      ]
    : [];
  let conversationCreated = false;
  t.conversation?.createMany?.mockImplementation(() => {
    conversationCreated = true;
    return Promise.resolve({ count: 1 });
  });
  t.conversation?.findMany?.mockImplementation(() =>
    Promise.resolve(
      conversationCreated
        ? [{ id: CONVERSATION, contactWaId: WA_ID, lastInboundAt: null, lastMessageAt: NOW }]
        : existingConversation,
    ),
  );
  let messagesCreated = false;
  t.message?.createMany?.mockImplementation(() => {
    messagesCreated = true;
    return Promise.resolve({ count: 1 });
  });
  t.message?.findMany?.mockImplementation(() =>
    Promise.resolve(
      messagesCreated
        ? [{ id: 'm1' }]
        : (scenario.storedMessageIds ?? []).map((metaMessageId) => ({ metaMessageId })),
    ),
  );
  t.student?.findMany?.mockImplementation((args: { select: Record<string, unknown> }) =>
    Promise.resolve(
      'counsellorMemberId' in args.select
        ? [...(scenario.students ?? []), ...(scenario.sponsorOf ?? []), STUDENT].map((id) => ({
            id,
            counsellorMemberId: scenario.counsellor ?? null,
          }))
        : (scenario.students ?? []).map((id) => ({ id, phoneKey: KEY })),
    ),
  );
  t.membership?.findMany?.mockImplementation((args: { where: { id: { in: string[] } } }) =>
    Promise.resolve(
      (scenario.members ?? []).filter(
        (member) => args.where.id.in.includes(member.id) && member.status === 'active',
      ),
    ),
  );
  let leadCreated = false;
  t.lead?.createMany?.mockImplementation(() => {
    leadCreated = true;
    return Promise.resolve({ count: 1 });
  });
  t.lead?.findMany?.mockImplementation((args: { select: Record<string, unknown> }) => {
    if ('ownerMemberId' in args.select) {
      return Promise.resolve(
        scenario.lead
          ? [{ id: scenario.lead.id, ownerMemberId: scenario.lead.ownerMemberId ?? null }]
          : [{ id: LEAD, ownerMemberId: null }],
      );
    }
    if (leadCreated) return Promise.resolve([{ id: LEAD, phoneKey: KEY }]);
    return Promise.resolve(
      scenario.lead
        ? [{ id: scenario.lead.id, phoneKey: KEY, studentId: scenario.lead.studentId }]
        : [],
    );
  });
  t.studentProfile?.findMany?.mockResolvedValue(
    (scenario.sponsorOf ?? []).map((studentId) => ({
      studentId,
      sponsors: [{ phoneKey: KEY }, { phoneKey: null }],
    })),
  );
  const db = t as unknown as TenantTransaction;
  return { t, db };
}

function firstArgument(mock: Mock | undefined): Record<string, unknown> {
  return (mock?.mock.calls[0]?.[0] ?? {}) as Record<string, unknown>;
}

describe('recordInboundMessages', () => {
  it('writes nothing for messages already stored', async () => {
    const { t, db } = setUp({ storedMessageIds: ['wamid.1'] });
    const result = await recordInboundMessages(db, ORG, CHANNEL, [message()], NOW);
    expect(result).toMatchObject({ messagesCreated: 0, messagesSkipped: 1, audit: [] });
    expect(t.message?.createMany).not.toHaveBeenCalled();
    expect(t.conversation?.update).not.toHaveBeenCalled();
  });

  it('stores a message repeated in one delivery once', async () => {
    const { t, db } = setUp({ conversation: { lastInboundAt: null } });
    await recordInboundMessages(db, ORG, CHANNEL, [message(), message()], NOW);
    const { data } = firstArgument(t.message?.createMany) as { data: unknown[] };
    expect(data).toHaveLength(1);
  });

  it('creates a lead in the number’s office for a number nobody has', async () => {
    const { t, db } = setUp();
    const result = await recordInboundMessages(db, ORG, CHANNEL, [message()], NOW);
    const { data } = firstArgument(t.lead?.createMany) as { data: Record<string, unknown>[] };
    expect(data).toEqual([
      expect.objectContaining({
        branchId: BRANCH,
        source: 'whatsapp',
        stage: 'new',
        ownerMemberId: null,
        fullName: 'Synthetic Student Zero',
        phone: `+${WA_ID}`,
        phoneKey: KEY,
        createdByMemberId: SYSTEM_ACTOR_ID,
      }),
    ]);
    const conversation = firstArgument(t.conversation?.createMany) as {
      data: Record<string, unknown>[];
    };
    expect(conversation.data[0]).toMatchObject({ leadId: LEAD, studentId: null });
    expect(result.audit.map((change) => change.action)).toEqual([
      'lead.whatsapp_enquiry',
      'whatsapp_message.receive',
    ]);
  });

  it('names a new lead with fixed text when the contact set no profile name', async () => {
    const { t, db } = setUp();
    await recordInboundMessages(db, ORG, CHANNEL, [message({ profileName: null })], NOW);
    const { data } = firstArgument(t.lead?.createMany) as { data: Record<string, unknown>[] };
    expect(data[0]?.fullName).toBe('WhatsApp enquiry');
  });

  it('links to the existing lead and its student, and creates no lead', async () => {
    const { t, db } = setUp({ lead: { id: LEAD, studentId: STUDENT } });
    const result = await recordInboundMessages(db, ORG, CHANNEL, [message()], NOW);
    expect(t.lead?.createMany).not.toHaveBeenCalled();
    const { data } = firstArgument(t.conversation?.createMany) as {
      data: Record<string, unknown>[];
    };
    expect(data[0]).toMatchObject({ leadId: LEAD, studentId: STUDENT });
    expect(result.leadsCreated).toBe(0);
  });

  it('links to the one student with the number and looks for no lead', async () => {
    const { t, db } = setUp({ students: [STUDENT] });
    await recordInboundMessages(db, ORG, CHANNEL, [message()], NOW);
    expect(t.lead?.createMany).not.toHaveBeenCalled();
    const { data } = firstArgument(t.conversation?.createMany) as {
      data: Record<string, unknown>[];
    };
    expect(data[0]).toMatchObject({ leadId: null, studentId: STUDENT });
  });

  it('links a sponsor’s number to the one student whose profile lists it, and creates no lead', async () => {
    const { t, db } = setUp({ sponsorOf: [STUDENT] });
    const result = await recordInboundMessages(db, ORG, CHANNEL, [message()], NOW);
    expect(t.lead?.createMany).not.toHaveBeenCalled();
    expect(t.lead?.findMany).not.toHaveBeenCalled();
    const { data } = firstArgument(t.conversation?.createMany) as {
      data: Record<string, unknown>[];
    };
    expect(data[0]).toMatchObject({ leadId: null, studentId: STUDENT });
    expect(result.leadsCreated).toBe(0);
    expect(t.studentProfile?.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { sponsors: { some: { phoneKey: { in: [KEY] } } } } }),
    );
  });

  it('links nobody and creates no lead when a sponsor’s number is on two students’ profiles', async () => {
    const { t, db } = setUp({ sponsorOf: [STUDENT, OTHER_STUDENT] });
    await recordInboundMessages(db, ORG, CHANNEL, [message()], NOW);
    expect(t.lead?.createMany).not.toHaveBeenCalled();
    const { data } = firstArgument(t.conversation?.createMany) as {
      data: Record<string, unknown>[];
    };
    expect(data[0]).toMatchObject({ leadId: null, studentId: null });
  });

  it('prefers the student’s own number over a sponsor match', async () => {
    const { t, db } = setUp({ students: [STUDENT], sponsorOf: [OTHER_STUDENT] });
    await recordInboundMessages(db, ORG, CHANNEL, [message()], NOW);
    const { data } = firstArgument(t.conversation?.createMany) as {
      data: Record<string, unknown>[];
    };
    expect(data[0]).toMatchObject({ studentId: STUDENT });
  });

  describe('assigning a new conversation', () => {
    const COUNSELLOR = '666666666666666666666666';
    const OWNER = '777777777777777777777777';
    const assigned = (t: ReturnType<typeof setUp>['t']) =>
      (firstArgument(t.conversation?.createMany) as { data: { assignedMemberId: unknown }[] })
        .data[0]?.assignedMemberId;

    it('assigns it to the linked student’s counsellor', async () => {
      const { t, db } = setUp({
        students: [STUDENT],
        counsellor: COUNSELLOR,
        members: [{ id: COUNSELLOR, role: 'counsellor', status: 'active' }],
      });
      await recordInboundMessages(db, ORG, CHANNEL, [message()], NOW);
      expect(assigned(t)).toBe(COUNSELLOR);
    });

    it('assigns it to the owner of an existing lead', async () => {
      const { t, db } = setUp({
        lead: { id: LEAD, studentId: null, ownerMemberId: OWNER },
        members: [{ id: OWNER, role: 'front_desk', status: 'active' }],
      });
      await recordInboundMessages(db, ORG, CHANNEL, [message()], NOW);
      expect(assigned(t)).toBe(OWNER);
    });

    it.each([
      ['a counsellor who has left', { id: COUNSELLOR, role: 'counsellor', status: 'deactivated' }],
      [
        'a colleague whose role does not work the inbox',
        { id: COUNSELLOR, role: 'finance', status: 'active' },
      ],
    ])('leaves it unassigned for %s', async (_case, member) => {
      const { t, db } = setUp({ students: [STUDENT], counsellor: COUNSELLOR, members: [member] });
      await recordInboundMessages(db, ORG, CHANNEL, [message()], NOW);
      expect(assigned(t)).toBeNull();
    });

    it('leaves a new lead’s conversation unassigned', async () => {
      const { t, db } = setUp();
      await recordInboundMessages(db, ORG, CHANNEL, [message()], NOW);
      expect(assigned(t)).toBeNull();
    });
  });

  it('links nobody and creates no lead when two students share the number', async () => {
    const { t, db } = setUp({ students: [STUDENT, OTHER_STUDENT] });
    await recordInboundMessages(db, ORG, CHANNEL, [message()], NOW);
    expect(t.lead?.createMany).not.toHaveBeenCalled();
    const { data } = firstArgument(t.conversation?.createMany) as {
      data: Record<string, unknown>[];
    };
    expect(data[0]).toMatchObject({ leadId: null, studentId: null });
  });

  it('raises unread, opens the window and keeps the later inbound time', async () => {
    const earlier = new Date('2026-12-09T04:00:00.000Z');
    const { t, db } = setUp({ conversation: { lastInboundAt: earlier } });
    await recordInboundMessages(
      db,
      ORG,
      CHANNEL,
      [message(), message({ metaMessageId: 'wamid.2', sentAt: '2026-12-09T05:30:00.000Z' })],
      NOW,
    );
    expect(t.conversation?.createMany).not.toHaveBeenCalled();
    const update = firstArgument(t.conversation?.update) as { data: Record<string, unknown> };
    expect(update.data).toMatchObject({
      unreadCount: { increment: 2 },
      lastInboundAt: new Date('2026-12-09T05:30:00.000Z'),
      status: 'open',
    });
    expect(update.data).not.toHaveProperty('documentReceived');
  });

  it('marks the conversation as waiting for a reply when the contact wrote last', async () => {
    const { t, db } = setUp({ conversation: { lastInboundAt: null } });
    await recordInboundMessages(db, ORG, CHANNEL, [message()], NOW);
    const update = firstArgument(t.conversation?.update) as { data: Record<string, unknown> };
    expect(update.data.awaitingReply).toBe(true);
  });

  it('does not mark it waiting when a late message is older than a reply already sent', async () => {
    const { t, db } = setUp({
      conversation: { lastInboundAt: null, lastMessageAt: new Date('2026-12-09T05:30:00.000Z') },
    });
    await recordInboundMessages(db, ORG, CHANNEL, [message()], NOW);
    const update = firstArgument(t.conversation?.update) as { data: Record<string, unknown> };
    expect(update.data).not.toHaveProperty('awaitingReply');
  });

  it('opens a new conversation as waiting for a reply', async () => {
    const { t, db } = setUp();
    await recordInboundMessages(db, ORG, CHANNEL, [message()], NOW);
    const created = firstArgument(t.conversation?.createMany) as {
      data: { awaitingReply: boolean }[];
    };
    expect(created.data[0]?.awaitingReply).toBe(true);
  });

  it('stores a voice message as audio and says so on the conversation, without the document flag', async () => {
    const { t, db } = setUp({ conversation: { lastInboundAt: null } });
    await recordInboundMessages(
      db,
      ORG,
      CHANNEL,
      [message({ type: 'audio', text: null, mediaMimeType: 'audio/ogg' })],
      NOW,
    );
    const created = firstArgument(t.message?.createMany) as { data: { type: string }[] };
    expect(created.data[0]?.type).toBe('audio');
    const update = firstArgument(t.conversation?.update) as { data: Record<string, unknown> };
    expect(update.data.lastInboundType).toBe('audio');
    expect(update.data).not.toHaveProperty('documentReceived');
  });

  it('keeps the newer message type when an older delivery arrives late', async () => {
    const { t, db } = setUp({
      conversation: { lastInboundAt: new Date('2026-12-09T05:45:00.000Z') },
    });
    await recordInboundMessages(db, ORG, CHANNEL, [message({ type: 'audio', text: null })], NOW);
    const update = firstArgument(t.conversation?.update) as { data: Record<string, unknown> };
    expect(update.data).not.toHaveProperty('lastInboundType');
  });

  it.each(['document', 'image'] as const)(
    'flags the conversation when a %s arrives',
    async (type) => {
      const { t, db } = setUp({ conversation: { lastInboundAt: null } });
      await recordInboundMessages(db, ORG, CHANNEL, [message({ type, text: null })], NOW);
      const update = firstArgument(t.conversation?.update) as { data: Record<string, unknown> };
      expect(update.data.documentReceived).toBe(true);
    },
  );
});

describe('applyDeliveryStatuses', () => {
  function status(state: InboundStatus['state'], errorCode: number | null = null): InboundStatus {
    return { metaMessageId: `wamid.${state}`, state, at: NOW.toISOString(), errorCode };
  }

  it.each([
    ['delivered', ['sent']],
    ['read', ['sent', 'delivered']],
  ] as const)('moves a sent message to %s only from an earlier state', async (state, earlier) => {
    const { t, db } = setUp();
    await applyDeliveryStatuses(db, [status(state)], NOW);
    expect(firstArgument(t.message?.updateMany)).toMatchObject({
      where: { direction: 'outbound', deliveryState: { in: earlier } },
      data: { deliveryState: state },
    });
  });

  it('records a failure with Meta’s error code, only from sent or delivered', async () => {
    const { t, db } = setUp();
    await applyDeliveryStatuses(db, [status('failed', 131047)], NOW);
    expect(firstArgument(t.message?.updateMany)).toMatchObject({
      where: { deliveryState: { in: ['sent', 'delivered'] } },
      data: { deliveryState: 'failed', deliveryErrorCode: 131047 },
    });
  });

  it('changes nothing for a sent status: that is where a message starts', async () => {
    const { t, db } = setUp();
    await applyDeliveryStatuses(db, [status('sent')], NOW);
    expect(t.message?.updateMany).not.toHaveBeenCalled();
  });
});
