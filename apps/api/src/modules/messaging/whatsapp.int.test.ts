import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { runWithContext } from '../../platform/context';
import { createDatabase, type Database } from '../../platform/db/database';
import {
  fakeWhatsAppSetup,
  SYNTHETIC_APP_SECRET,
  syntheticDelivery,
  syntheticWaId,
} from '../../test/synthetic-whatsapp';
import {
  buildSessionApp,
  createTestOrganisation,
  type SessionApp,
  type TestOrganisation,
} from '../../test/tenant-harness';
import { fakeNumberForCode } from './fake-whatsapp-gateway';
import { signLikeMeta } from './meta-signature';

/**
 * WhatsApp against the real database: connecting a number, settings isolation
 * between organisations, and the webhook with its inbound job, including
 * organisation A's path with organisation B's number.
 */

const TEN_MINUTES_MS = 10 * 60 * 1000;
const ONE_MINUTE_MS = 60 * 1000;

let db: Database;
let session: SessionApp;
const setup = fakeWhatsAppSetup();
let orgA: TestOrganisation;
let orgB: TestOrganisation;
let numberA: { phoneNumberId: string; channelAccountId: string };
let numberB: { phoneNumberId: string; channelAccountId: string };

interface Started {
  attemptId: string;
  code: string;
  state: string;
}

async function startConnect(org: TestOrganisation): Promise<Started> {
  session.signInAs(org.owner);
  const started = await session.request('POST', '/settings/whatsapp/connect', {
    branchId: org.branchId,
  });
  if (started.statusCode !== 200) throw new Error(`connect: ${started.body}`);
  const { attemptId, dialogUrl } = started.json<{ attemptId: string; dialogUrl: string }>();
  // The fake's dialog sends the browser straight back with a code, as Meta's would.
  const url = new URL(dialogUrl);
  return {
    attemptId,
    code: url.searchParams.get('code') ?? '',
    state: url.searchParams.get('state') ?? '',
  };
}

async function connect(org: TestOrganisation) {
  const started = await startConnect(org);
  const completed = await session.request('POST', '/settings/whatsapp/connect/complete', {
    code: started.code,
    state: started.state,
  });
  if (completed.statusCode !== 200) throw new Error(`complete: ${completed.body}`);
  await session.runJobs(org.orgId);
  const settings = await session.request('GET', '/settings/whatsapp');
  const { numbers } = settings.json<{ numbers: { id: string }[] }>();
  const channelAccountId = numbers[0]?.id ?? '';
  return { phoneNumberId: fakeNumberForCode(started.code).phoneNumberId, channelAccountId };
}

function deliver(orgId: string, body: unknown, secret = SYNTHETIC_APP_SECRET) {
  const raw = JSON.stringify(body);
  return session.app.inject({
    method: 'POST',
    url: `/api/webhooks/whatsapp/${orgId}`,
    payload: raw,
    headers: {
      'content-type': 'application/json',
      'x-hub-signature-256': signLikeMeta(raw, secret),
    },
  });
}

function asOrg<TResult>(org: TestOrganisation, work: () => Promise<TResult>): Promise<TResult> {
  return runWithContext({ requestId: 'test', actor: org.owner.actor }, work);
}

const eventsFor = (org: TestOrganisation, channelAccountId: string) =>
  asOrg(org, () => db.tenant.whatsAppWebhookEvent.count({ where: { channelAccountId } }));

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  session = await buildSessionApp(db, { whatsApp: setup, encryptionKey: randomBytes(32) });
  orgA = await createTestOrganisation(db, 'whatsapp-a');
  orgB = await createTestOrganisation(db, 'whatsapp-b');
  numberA = await connect(orgA);
  numberB = await connect(orgB);
});

afterAll(async () => {
  await session.app.close();
  await db.disconnect();
});

describe('connecting a number', () => {
  it('stores the number with a sealed token and subscribes to this organisation’s callback', async () => {
    expect(numberA.channelAccountId).toMatch(/^[0-9a-f]{24}$/);
    const account = await asOrg(orgA, () =>
      db.tenant.channelAccount.findUniqueOrThrow({
        where: { id: numberA.channelAccountId },
        select: { status: true, tokenSealed: true, branchId: true },
      }),
    );
    expect(account).toMatchObject({ status: 'connected', branchId: orgA.branchId });
    expect(account.tokenSealed).not.toContain('fake-token');
    expect(setup.gateway.subscriptions.map((s) => s.callbackUrl)).toContain(
      `http://localhost:4000/api/webhooks/whatsapp/${orgA.orgId}`,
    );
  });

  it('shows the number in settings without a token', async () => {
    session.signInAs(orgA.counsellor);
    const response = await session.request('GET', '/settings/whatsapp');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      available: true,
      numbers: [{ id: numberA.channelAccountId, status: 'connected' }],
      latestAttempt: { status: 'connected', connectedCount: 1 },
    });
    expect(response.body).not.toContain('fake-token');
    expect(response.body).not.toContain('tokenSealed');
  });

  it('refuses a state used once already', async () => {
    const started = await startConnect(orgA);
    const body = { code: started.code, state: started.state };
    expect(
      (await session.request('POST', '/settings/whatsapp/connect/complete', body)).statusCode,
    ).toBe(200);
    const again = await session.request('POST', '/settings/whatsapp/connect/complete', body);
    expect(again.json()).toMatchObject({ error: { code: 'conflict' } });
    await session.runJobs(orgA.orgId);
  });

  it('refuses a state after ten minutes', async () => {
    const started = await startConnect(orgA);
    session.clock.advance(TEN_MINUTES_MS);
    const response = await session.request('POST', '/settings/whatsapp/connect/complete', {
      code: started.code,
      state: started.state,
    });
    expect(response.json()).toMatchObject({ error: { code: 'conflict' } });
  });

  it('refuses organisation A’s state completed by organisation B’s owner', async () => {
    const started = await startConnect(orgA);
    session.signInAs(orgB.owner);
    const response = await session.request('POST', '/settings/whatsapp/connect/complete', {
      code: started.code,
      state: started.state,
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('refuses completion by a branch manager, who may not manage WhatsApp', async () => {
    const started = await startConnect(orgA);
    session.signInAs(orgA.manager);
    const response = await session.request('POST', '/settings/whatsapp/connect/complete', {
      code: started.code,
      state: started.state,
    });
    expect(response.json()).toMatchObject({ error: { code: 'forbidden' } });
  });
});

describe('organisation A cannot reach organisation B’s number', () => {
  it('does not list it', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request('GET', '/settings/whatsapp');
    const ids = response.json<{ numbers: { id: string }[] }>().numbers.map((n) => n.id);
    expect(ids).not.toContain(numberB.channelAccountId);
  });

  it('cannot disconnect it, and it stays connected', async () => {
    session.signInAs(orgA.owner);
    const response = await session.request('POST', '/settings/whatsapp/disconnect', {
      channelAccountId: numberB.channelAccountId,
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    session.signInAs(orgB.owner);
    const settings = await session.request('GET', '/settings/whatsapp');
    expect(settings.json()).toMatchObject({
      numbers: [{ id: numberB.channelAccountId, status: 'connected' }],
    });
  });
});

describe('the webhook', () => {
  it('drops organisation B’s number arriving on organisation A’s path', async () => {
    const before = [
      await eventsFor(orgA, numberB.channelAccountId),
      await eventsFor(orgB, numberB.channelAccountId),
    ];
    const response = await deliver(
      orgA.orgId,
      syntheticDelivery({
        phoneNumberId: numberB.phoneNumberId,
        waId: syntheticWaId(),
        messages: [
          { id: `wamid.cross.${randomBytes(4).toString('hex')}`, type: 'text', text: 'x' },
        ],
      }),
    );
    expect(response.statusCode).toBe(200);
    expect(await session.runJobs(orgA.orgId, orgB.orgId)).toBe(0);
    expect([
      await eventsFor(orgA, numberB.channelAccountId),
      await eventsFor(orgB, numberB.channelAccountId),
    ]).toEqual(before);
  });

  it('drops a delivery for an organisation that does not exist', async () => {
    const response = await deliver(
      randomBytes(12).toString('hex'),
      syntheticDelivery({
        phoneNumberId: numberA.phoneNumberId,
        messages: [{ id: 'wamid.x', type: 'text' }],
      }),
    );
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ received: true });
  });

  it('refuses a delivery signed with another secret', async () => {
    const response = await deliver(
      orgA.orgId,
      syntheticDelivery({
        phoneNumberId: numberA.phoneNumberId,
        messages: [{ id: 'wamid.y', type: 'text' }],
      }),
      'synthetic-other-secret-0000',
    );
    expect(response.statusCode).toBe(401);
  });

  it('creates a WhatsApp lead and conversation once when Meta replays a delivery', async () => {
    const waId = syntheticWaId();
    const body = syntheticDelivery({
      phoneNumberId: numberA.phoneNumberId,
      waId,
      messages: [
        { id: `wamid.${waId}.1`, type: 'text', text: 'Synthetic hello' },
        { id: `wamid.${waId}.2`, type: 'document', mimeType: 'application/pdf' },
      ],
    });
    expect((await deliver(orgA.orgId, body)).statusCode).toBe(200);
    expect((await deliver(orgA.orgId, body)).statusCode).toBe(200);
    expect(await session.runJobs(orgA.orgId)).toBe(1);
    expect(session.jobFaults).toEqual([]);

    const conversation = await asOrg(orgA, () =>
      db.tenant.conversation.findFirstOrThrow({
        where: { channelAccountId: numberA.channelAccountId, contactWaId: waId },
        select: {
          id: true,
          leadId: true,
          unreadCount: true,
          documentReceived: true,
          lastInboundAt: true,
        },
      }),
    );
    expect(conversation).toMatchObject({ unreadCount: 2, documentReceived: true });
    expect(conversation.lastInboundAt).not.toBeNull();
    const messages = await asOrg(orgA, () =>
      db.tenant.message.count({ where: { conversationId: conversation.id } }),
    );
    expect(messages).toBe(2);

    session.signInAs(orgA.owner);
    const lead = await session.request('GET', `/leads/${conversation.leadId ?? ''}`);
    expect(lead.json()).toMatchObject({ source: 'whatsapp', stage: 'new', phone: `+${waId}` });
    const events = await asOrg(orgA, () =>
      db.tenant.whatsAppWebhookEvent.findMany({
        where: { channelAccountId: numberA.channelAccountId, processedAt: { not: null } },
        select: { batchSealed: true },
      }),
    );
    expect(events).toHaveLength(1);
    expect(events.every((event) => event.batchSealed === null)).toBe(true);
  });

  it('links a sender to the lead that already has the number, without a second lead', async () => {
    const waId = syntheticWaId();
    session.signInAs(orgA.frontDesk);
    const created = await session.request('POST', '/leads', {
      fullName: 'Synthetic Walk In',
      phone: `+${waId}`,
      source: 'walk_in',
      branchId: orgA.branchId,
    });
    const leadId = created.json<{ leadId: string }>().leadId;
    await deliver(
      orgA.orgId,
      syntheticDelivery({
        phoneNumberId: numberA.phoneNumberId,
        waId,
        messages: [{ id: `wamid.${waId}.1`, type: 'text', text: 'Synthetic hello' }],
      }),
    );
    await session.runJobs(orgA.orgId);
    const conversation = await asOrg(orgA, () =>
      db.tenant.conversation.findFirstOrThrow({
        where: { channelAccountId: numberA.channelAccountId, contactWaId: waId },
        select: { leadId: true },
      }),
    );
    expect(conversation.leadId).toBe(leadId);
    const leads = await asOrg(orgA, () =>
      db.tenant.lead.count({ where: { phoneKey: waId.slice(-10) } }),
    );
    expect(leads).toBe(1);
  });

  it('moves a sent message forward on statuses and never back', async () => {
    const metaMessageId = `wamid.out.${randomBytes(6).toString('hex')}`;
    await asOrg(orgA, async () => {
      const conversation = await db.tenant.conversation.findFirstOrThrow({
        where: { channelAccountId: numberA.channelAccountId },
        select: { id: true },
      });
      await db.tenant.message.create({
        data: {
          orgId: orgA.orgId,
          conversationId: conversation.id,
          direction: 'outbound',
          type: 'text',
          text: 'Synthetic reply',
          metaMessageId,
          sentAt: new Date(),
          deliveryState: 'sent',
          sentByMemberId: orgA.counsellor.memberId,
        },
        select: { id: true },
      });
    });
    await deliver(
      orgA.orgId,
      syntheticDelivery({
        phoneNumberId: numberA.phoneNumberId,
        statuses: [
          { id: metaMessageId, status: 'delivered' },
          { id: metaMessageId, status: 'read' },
        ],
      }),
    );
    await session.runJobs(orgA.orgId);
    await deliver(
      orgA.orgId,
      syntheticDelivery({
        phoneNumberId: numberA.phoneNumberId,
        statuses: [{ id: metaMessageId, status: 'delivered' }],
      }),
    );
    await session.runJobs(orgA.orgId);
    const stored = await asOrg(orgA, () =>
      db.tenant.message.findFirstOrThrow({
        where: { metaMessageId },
        select: { deliveryState: true },
      }),
    );
    expect(stored.deliveryState).toBe('read');
  });

  it('stops accepting a number’s events once it is disconnected', async () => {
    const other = await createTestOrganisation(db, 'whatsapp-c');
    const number = await connect(other);
    session.signInAs(other.owner);
    const disconnected = await session.request('POST', '/settings/whatsapp/disconnect', {
      channelAccountId: number.channelAccountId,
    });
    expect(disconnected.statusCode).toBe(200);
    await deliver(
      other.orgId,
      syntheticDelivery({
        phoneNumberId: number.phoneNumberId,
        messages: [{ id: `wamid.${randomBytes(4).toString('hex')}`, type: 'text', text: 'x' }],
      }),
    );
    expect(await eventsFor(other, number.channelAccountId)).toBe(0);
  });
});

describe('a suspended organisation’s webhook', () => {
  const setStatus = (orgId: string, status: 'active' | 'suspended') =>
    db.global.organisation.update({ where: { id: orgId }, data: { status }, select: { id: true } });

  it('stores the event sealed, holds its processing, and processes it after a restore', async () => {
    const org = await createTestOrganisation(db, 'whatsapp-suspended');
    const number = await connect(org);
    await setStatus(org.orgId, 'suspended');
    const waId = syntheticWaId();
    const response = await deliver(
      org.orgId,
      syntheticDelivery({
        phoneNumberId: number.phoneNumberId,
        waId,
        messages: [{ id: `wamid.${waId}.1`, type: 'text', text: 'Synthetic hello' }],
      }),
    );
    expect(response.json()).toEqual({ received: true });
    const stored = await asOrg(org, () =>
      db.tenant.whatsAppWebhookEvent.findFirstOrThrow({
        where: { channelAccountId: number.channelAccountId },
        select: { batchSealed: true, processedAt: true },
      }),
    );
    expect(stored.batchSealed).not.toBeNull();
    expect(stored.batchSealed).not.toContain('Synthetic hello');
    expect(stored.processedAt).toBeNull();
    expect(await session.runJobs(org.orgId)).toBe(0);

    await setStatus(org.orgId, 'active');
    expect(await session.runJobs(org.orgId)).toBe(1);
    expect(session.jobFaults).toEqual([]);
    const conversations = await asOrg(org, () =>
      db.tenant.conversation.count({
        where: { channelAccountId: number.channelAccountId, contactWaId: waId },
      }),
    );
    expect(conversations).toBe(1);
  });
});

describe('sends held after a suspension', () => {
  const setStatus = (orgId: string, status: 'active' | 'suspended') =>
    db.global.organisation.update({ where: { id: orgId }, data: { status }, select: { id: true } });

  /** What the admin portal's suspend writes to the tenant: the status, and its audit copy. */
  async function suspend(org: TestOrganisation) {
    await setStatus(org.orgId, 'suspended');
    await asOrg(org, () =>
      db.tenant.auditEvent.create({
        data: {
          orgId: org.orgId,
          actorUserId: randomBytes(12).toString('hex'),
          actorKind: 'platform_support',
          action: 'tenant.suspend',
          resourceType: 'organisation',
          resourceId: org.orgId,
          requestId: 'test',
          occurredAt: new Date(session.clock.now().getTime() + 1),
        },
        select: { id: true },
      }),
    );
    // Time passes before anyone restores it.
    session.clock.advance(ONE_MINUTE_MS);
  }

  async function conversationWithInbound(org: TestOrganisation, phoneNumberId: string) {
    const waId = syntheticWaId();
    await deliver(
      org.orgId,
      syntheticDelivery({
        phoneNumberId,
        waId,
        sentAt: session.clock.now(),
        messages: [{ id: `wamid.${waId}.1`, type: 'text', text: 'Synthetic hello' }],
      }),
    );
    await session.runJobs(org.orgId);
    const conversation = await asOrg(org, () =>
      db.tenant.conversation.findFirstOrThrow({
        where: { contactWaId: waId },
        select: { id: true },
      }),
    );
    return conversation.id;
  }

  async function queueText(org: TestOrganisation, conversationId: string): Promise<string> {
    session.signInAs(org.owner);
    const sent = await session.request('POST', `/inbox/conversations/${conversationId}/messages`, {
      kind: 'text',
      text: 'Synthetic reply',
    });
    if (sent.statusCode !== 200) throw new Error(`send: ${sent.body}`);
    return sent.json<{ id: string }>().id;
  }

  const stateOf = (org: TestOrganisation, messageId: string) =>
    asOrg(org, () =>
      db.tenant.message.findUniqueOrThrow({
        where: { id: messageId },
        select: { deliveryState: true },
      }),
    ).then((message) => message.deliveryState);

  it('holds sends queued before a suspension, then a person sends one and cancels another', async () => {
    const org = await createTestOrganisation(db, 'whatsapp-held');
    const number = await connect(org);
    const conversationId = await conversationWithInbound(org, number.phoneNumberId);
    const toSend = await queueText(org, conversationId);
    const toCancel = await queueText(org, conversationId);
    const sentBefore = setup.gateway.sent.length;

    await suspend(org);
    expect(await session.runJobs(org.orgId)).toBe(0);
    await setStatus(org.orgId, 'active');
    expect(await session.runJobs(org.orgId)).toBe(2);
    expect(session.jobFaults).toEqual([]);
    expect(setup.gateway.sent.length).toBe(sentBefore);
    expect([await stateOf(org, toSend), await stateOf(org, toCancel)]).toEqual(['held', 'held']);

    session.signInAs(org.owner);
    const listed = await session.request('GET', '/inbox/held-messages');
    const ids = listed
      .json<{ items: { message: { id: string } }[] }>()
      .items.map((i) => i.message.id);
    expect(ids).toEqual(expect.arrayContaining([toSend, toCancel]));
    const detail = (await session.request('GET', `/inbox/conversations/${conversationId}`)).json<{
      contactPhone: string;
      profileName: string | null;
      link: unknown;
    }>();
    const heldItem = listed
      .json<{ items: { conversationId: string; message: { id: string } }[] }>()
      .items.find((item) => item.message.id === toSend);
    expect(heldItem).toMatchObject({
      conversationId,
      contactPhone: detail.contactPhone,
      profileName: detail.profileName,
      link: detail.link,
    });

    const sent = await session.request('POST', `/inbox/held-messages/${toSend}/send`);
    expect(sent.json()).toEqual({ messageId: toSend, deliveryState: 'queued' });
    const cancelled = await session.request('POST', `/inbox/held-messages/${toCancel}/cancel`);
    expect(cancelled.json()).toEqual({ messageId: toCancel, deliveryState: 'cancelled' });
    expect(await session.runJobs(org.orgId)).toBe(1);
    expect(setup.gateway.sent.length).toBe(sentBefore + 1);
    expect([await stateOf(org, toSend), await stateOf(org, toCancel)]).toEqual([
      'sent',
      'cancelled',
    ]);
    const again = await session.request('POST', `/inbox/held-messages/${toCancel}/send`);
    expect(again.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('keeps one organisation’s held sends from another', async () => {
    const org = await createTestOrganisation(db, 'whatsapp-held-b');
    const number = await connect(org);
    const conversationId = await conversationWithInbound(org, number.phoneNumberId);
    const held = await queueText(org, conversationId);
    await suspend(org);
    await setStatus(org.orgId, 'active');
    await session.runJobs(org.orgId);
    expect(await stateOf(org, held)).toBe('held');

    session.signInAs(orgA.owner);
    const listed = await session.request('GET', '/inbox/held-messages?limit=100');
    expect(listed.body).not.toContain(held);
    for (const action of ['send', 'cancel']) {
      const response = await session.request('POST', `/inbox/held-messages/${held}/${action}`);
      expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    }
    expect(await stateOf(org, held)).toBe('held');
  });
});
