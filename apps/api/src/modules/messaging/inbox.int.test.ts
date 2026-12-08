import { randomBytes } from 'node:crypto';
import { AI_INBOX_ASSISTANCE_FLAG } from '@aos/shared';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { loadAiEnv } from '../../config/env';
import { runWithContext } from '../../platform/context';
import { createDatabase, type Database } from '../../platform/db/database';
import { GLOBAL_FLAG_TARGET, isOnGloballyAndForTenant } from '../../platform/flags/feature-flags';
import { captureLogs } from '../../test/log-capture';
import { SYNTHETIC } from '../../test/synthetic';
import {
  fakeWhatsAppSetup,
  SYNTHETIC_APP_SECRET,
  syntheticDelivery,
  syntheticWaId,
} from '../../test/synthetic-whatsapp';
import {
  buildSessionApp,
  createTestOrganisation,
  syntheticPhone,
  type SessionApp,
  type TestMember,
  type TestOrganisation,
} from '../../test/tenant-harness';
import { createAiGatewayDeps } from '../ai';
import { CONSENT_NOTICE, createAiConsentCheck } from '../consent';
import { fakeNumberForCode } from './fake-whatsapp-gateway';
import { signLikeMeta } from './meta-signature';

/**
 * The WhatsApp inbox against the real database, through the production
 * wiring: organisation A cannot reach B's conversations through any inbox
 * route; sends, template syncs and AI suggestions run as jobs; nothing
 * personal reaches the logs. Only Meta and the model endpoint are fake.
 */

const HOUR_MS = 3_600_000;
const SYNTHETIC_REPLY_TEXT = 'Synthetic reply from the counsellor';
const SYNTHETIC_DRAFT = 'Your counsellor will confirm the synthetic file fee.';

/** The model endpoint, faked at fetch: always a valid reply draft. */
const modelEndpoint = {
  calls: 0,
  fetch: (() => {
    modelEndpoint.calls += 1;
    return Promise.resolve(
      Response.json({
        stop_reason: 'end_turn',
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              outcome: 'reply',
              reply: SYNTHETIC_DRAFT,
              declineReason: null,
              instructionsFound: false,
            }),
          },
        ],
        usage: { input_tokens: 2_000, output_tokens: 300 },
      }),
    );
  }) as typeof fetch,
};

const consentBody = {
  noticeVersion: CONSENT_NOTICE.version,
  servicePurposeAccepted: true,
  crossBorderAccepted: true,
  aiReadingAccepted: true,
  givenBy: 'student',
};

let db: Database;
let session: SessionApp;
const logs = captureLogs('info');
const setup = fakeWhatsAppSetup();
let orgA: TestOrganisation;
let orgB: TestOrganisation;
let channelA = '';
let channelB = '';
let conversationA = '';
let conversationB = '';

async function connect(org: TestOrganisation): Promise<{ phoneNumberId: string; id: string }> {
  session.signInAs(org.owner);
  const started = await session.request('POST', '/settings/whatsapp/connect', {
    branchId: org.branchId,
  });
  const dialog = new URL(started.json<{ dialogUrl: string }>().dialogUrl);
  const code = dialog.searchParams.get('code') ?? '';
  await session.request('POST', '/settings/whatsapp/connect/complete', {
    code,
    state: dialog.searchParams.get('state') ?? '',
  });
  await session.runJobs(org.orgId);
  const settings = await session.request('GET', '/settings/whatsapp');
  const id = settings.json<{ numbers: { id: string }[] }>().numbers[0]?.id ?? '';
  return { phoneNumberId: fakeNumberForCode(code).phoneNumberId, id };
}

/** The contact writes now, so the 24-hour window is open. Returns the conversation's ID. */
async function contactWrites(org: TestOrganisation, phoneNumberId: string): Promise<string> {
  const waId = syntheticWaId();
  const raw = JSON.stringify(
    syntheticDelivery({
      phoneNumberId,
      waId,
      sentAt: new Date(session.clock.now().getTime() - HOUR_MS),
      messages: [{ id: `wamid.${randomBytes(6).toString('hex')}`, type: 'text', text: 'Hello' }],
    }),
  );
  await session.app.inject({
    method: 'POST',
    url: `/api/webhooks/whatsapp/${org.orgId}`,
    payload: raw,
    headers: {
      'content-type': 'application/json',
      'x-hub-signature-256': signLikeMeta(raw, SYNTHETIC_APP_SECRET),
    },
  });
  await session.runJobs(org.orgId);
  const conversation = await runWithContext({ requestId: 'test', actor: org.owner.actor }, () =>
    db.tenant.conversation.findFirstOrThrow({
      where: { contactWaId: waId },
      select: { id: true },
    }),
  );
  return conversation.id;
}

async function as(
  member: TestMember,
  method: 'GET' | 'POST',
  url: string,
  body?: Record<string, unknown>,
) {
  session.signInAs(member);
  return session.request(method, url, body);
}

async function setFlag(targetOrganisationId: string): Promise<void> {
  const scope = targetOrganisationId === GLOBAL_FLAG_TARGET ? 'global' : 'tenant';
  const changedByStaffId = randomBytes(12).toString('hex');
  await db.global.featureFlag.upsert({
    where: { key_targetOrganisationId: { key: AI_INBOX_ASSISTANCE_FLAG, targetOrganisationId } },
    create: {
      key: AI_INBOX_ASSISTANCE_FLAG,
      scope,
      targetOrganisationId,
      enabled: true,
      changedByStaffId,
    },
    update: { enabled: true, changedByStaffId },
  });
}

async function createStudent(org: TestOrganisation): Promise<string> {
  const created = await as(org.owner, 'POST', '/students', {
    fullName: SYNTHETIC.studentName,
    phone: syntheticPhone(),
    email: `nobody+${randomBytes(4).toString('hex')}@synthetic.invalid`,
    branchId: org.branchId,
    destinationCountry: 'AU',
    counsellorMemberId: org.counsellor.memberId,
  });
  return created.json<{ studentId: string }>().studentId;
}

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  const ai = createAiGatewayDeps({
    database: db,
    env: loadAiEnv({
      ANTHROPIC_API_KEY: 'synthetic-key',
      AI_MONTHLY_BUDGET_MINOR_UNITS: '1000000',
    }),
    fetch: modelEndpoint.fetch,
    isFeatureOn: (key, orgId) => isOnGloballyAndForTenant(db.global, key, orgId),
    hasAiConsent: createAiConsentCheck(db),
  });
  session = await buildSessionApp(db, {
    whatsApp: setup,
    ai,
    logger: logs.logger,
    encryptionKey: randomBytes(32),
  });
  orgA = await createTestOrganisation(db, 'inbox-a');
  orgB = await createTestOrganisation(db, 'inbox-b');
  const numberA = await connect(orgA);
  const numberB = await connect(orgB);
  channelA = numberA.id;
  channelB = numberB.id;
  conversationA = await contactWrites(orgA, numberA.phoneNumberId);
  conversationB = await contactWrites(orgB, numberB.phoneNumberId);
  // The global flag is shared by every run on this database; a new organisation has no tenant flag.
  await setFlag(GLOBAL_FLAG_TARGET);
  await setFlag(orgA.orgId);
});

afterAll(async () => {
  expect(session.jobFaults).toEqual([]);
  await session.app.close();
  await db.disconnect();
});

describe('organisation A reaching organisation B’s conversation', () => {
  const base = () => `/inbox/conversations/${conversationB}`;

  it('does not list it', async () => {
    const list = await as(orgA.owner, 'GET', '/inbox/conversations');
    const ids = list.json<{ items: { id: string }[] }>().items.map((item) => item.id);
    expect(ids).toContain(conversationA);
    expect(ids).not.toContain(conversationB);
  });

  it('does not list it as waiting for a reply', async () => {
    const list = await as(orgA.owner, 'GET', '/inbox/conversations?view=needs_reply');
    const ids = list.json<{ items: { id: string }[] }>().items.map((item) => item.id);
    expect(ids).toContain(conversationA);
    expect(ids).not.toContain(conversationB);
  });

  it('does not find it by its number', async () => {
    const own = await as(orgB.owner, 'GET', base());
    const digits = own.json<{ contactPhone: string }>().contactPhone.replace(/\D/g, '');
    const found = await as(orgA.owner, 'POST', '/inbox/conversations/search', { text: digits });
    expect(found.statusCode).toBe(200);
    expect(found.json<{ items: { id: string }[] }>().items.map((item) => item.id)).not.toContain(
      conversationB,
    );
  });

  it.each([
    ['read it', 'GET', '', undefined],
    ['read its messages', 'GET', '/messages', undefined],
    ['read its notes', 'GET', '/notes', undefined],
    ['list its templates', 'GET', '/templates', undefined],
    ['mark it read', 'POST', '/read', undefined],
    ['send to it', 'POST', '/messages', { kind: 'text', text: SYNTHETIC_REPLY_TEXT }],
    ['send it the upload link', 'POST', '/upload-link', undefined],
    ['assign it', 'POST', '/assign', { memberId: null }],
    ['add a note', 'POST', '/notes', { text: 'Synthetic note' }],
    ['link it', 'POST', '/link', { kind: 'none' }],
    ['record opt-in', 'POST', '/opt-in', { source: 'in_person' }],
    ['record opt-out', 'POST', '/opt-out', undefined],
    ['close it', 'POST', '/close', undefined],
    ['mark a document handled', 'POST', '/document-handled', {}],
    ['reopen it', 'POST', '/reopen', undefined],
    ['ask for a suggestion', 'POST', '/suggestions', { kind: 'reply' }],
  ] as const)('cannot %s', async (_what, method, path, body) => {
    const response = await as(orgA.owner, method, `${base()}${path}`, body);
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('left it unchanged', async () => {
    const own = await as(orgB.owner, 'GET', base());
    expect(own.json()).toMatchObject({
      status: 'open',
      assignedTo: null,
      optIn: null,
      unreadCount: 1,
    });
    const notes = await as(orgB.owner, 'GET', `${base()}/notes`);
    expect(notes.json<{ items: unknown[] }>().items).toEqual([]);
    const messages = await as(orgB.owner, 'GET', `${base()}/messages`);
    expect(messages.json<{ items: { id: string; deliveryState: string }[] }>().items).toHaveLength(
      1,
    );
  });

  it('cannot sync or read the template sync of B’s number', async () => {
    const sync = await as(orgA.owner, 'POST', '/settings/whatsapp/templates/sync', {
      channelAccountId: channelB,
    });
    expect(sync.json()).toMatchObject({ error: { code: 'not_found' } });
    const status = await as(orgA.owner, 'GET', `/settings/whatsapp/templates/sync/${channelB}`);
    expect(status.json()).toMatchObject({ error: { code: 'not_found' } });
  });

  it('cannot link its own conversation to B’s student', async () => {
    const studentOfB = await createStudent(orgB);
    const response = await as(orgA.owner, 'POST', `/inbox/conversations/${conversationA}/link`, {
      kind: 'student',
      studentId: studentOfB,
    });
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('scope within an organisation', () => {
  it('shows an unassigned conversation on their office’s number to a counsellor', async () => {
    const response = await as(orgA.counsellor, 'GET', `/inbox/conversations/${conversationA}`);
    expect(response.json()).toMatchObject({ id: conversationA, window: { open: true } });
  });

  it('finds its own conversation by the contact’s number', async () => {
    const own = await as(orgA.owner, 'GET', `/inbox/conversations/${conversationA}`);
    const digits = own.json<{ contactPhone: string }>().contactPhone.replace(/\D/g, '');
    const found = await as(orgA.counsellor, 'POST', '/inbox/conversations/search', {
      text: digits.slice(-6),
    });
    expect(found.json<{ items: { id: string }[] }>().items.map((item) => item.id)).toContain(
      conversationA,
    );
  });

  // Documentation officers read the inbox since the 9 December 2026 review, but only
  // conversations linked to a student in their offices: never an unlinked one.
  it('does not show a documentation officer an unlinked conversation', async () => {
    const list = await as(orgA.officer, 'GET', '/inbox/conversations');
    expect(list.json<{ items: { id: string }[] }>().items.map((item) => item.id)).not.toContain(
      conversationA,
    );
    const read = await as(orgA.officer, 'GET', `/inbox/conversations/${conversationA}`);
    expect(read.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('sending', () => {
  it('saves a reply as queued and the send job hands it to Meta', async () => {
    const sent = await as(
      orgA.counsellor,
      'POST',
      `/inbox/conversations/${conversationA}/messages`,
      { kind: 'text', text: SYNTHETIC_REPLY_TEXT },
    );
    expect(sent.json<{ id: string; deliveryState: string; text: string }>().deliveryState).toBe(
      'queued',
    );
    await session.runJobs(orgA.orgId);
    expect(setup.gateway.sent.some((message) => message.text === SYNTHETIC_REPLY_TEXT)).toBe(true);
    const waiting = await as(orgA.counsellor, 'GET', '/inbox/conversations?view=needs_reply');
    expect(waiting.json<{ items: { id: string }[] }>().items.map((item) => item.id)).not.toContain(
      conversationA,
    );
    const messages = await as(
      orgA.counsellor,
      'GET',
      `/inbox/conversations/${conversationA}/messages`,
    );
    expect(
      messages.json<{ items: { id: string; deliveryState: string }[] }>().items[0],
    ).toMatchObject({
      id: sent.json<{ id: string; deliveryState: string; text: string }>().id,
      deliveryState: 'sent',
    });
  });

  it('syncs the number’s templates and sends one with its variable', async () => {
    const requested = await as(orgA.owner, 'POST', '/settings/whatsapp/templates/sync', {
      channelAccountId: channelA,
    });
    expect(requested.json<{ suggestionId: string; status: string }>().status).toBe('queued');
    await session.runJobs(orgA.orgId);
    const status = await as(orgA.owner, 'GET', `/settings/whatsapp/templates/sync/${channelA}`);
    expect(status.json()).toMatchObject({ status: 'succeeded', templateCount: 2, failure: null });

    const templates = await as(
      orgA.frontDesk,
      'GET',
      `/inbox/conversations/${conversationA}/templates`,
    );
    const approved = templates
      .json<{ items: { id: string; name: string; status: string }[] }>()
      .items.find((item) => item.status === 'approved');
    const pending = templates
      .json<{ items: { id: string; name: string; status: string }[] }>()
      .items.find((item) => item.status === 'pending');
    expect(approved?.name).toBe('synthetic_follow_up');

    const refused = await as(orgA.owner, 'POST', `/inbox/conversations/${conversationA}/messages`, {
      kind: 'template',
      templateId: pending?.id ?? '',
      parameters: [],
    });
    expect(refused.json()).toMatchObject({ error: { code: 'conflict' } });

    const sent = await as(orgA.owner, 'POST', `/inbox/conversations/${conversationA}/messages`, {
      kind: 'template',
      templateId: approved?.id ?? '',
      parameters: ['Synthetic'],
    });
    expect(sent.json<{ id: string; deliveryState: string; text: string }>().text).toContain(
      'Hello Synthetic',
    );
    await session.runJobs(orgA.orgId);
    expect(setup.gateway.sent.at(-1)).toMatchObject({
      templateName: 'synthetic_follow_up',
      parameters: ['Synthetic'],
    });
  });
});

describe('the upload link and AI suggestions on a linked student', () => {
  let studentId = '';
  const base = () => `/inbox/conversations/${conversationA}`;

  beforeAll(async () => {
    studentId = await createStudent(orgA);
    const linked = await as(orgA.owner, 'POST', `${base()}/link`, { kind: 'student', studentId });
    expect(linked.statusCode).toBe(200);
  });

  it('asks staff to invite the student to the portal first', async () => {
    const response = await as(orgA.owner, 'POST', `${base()}/upload-link`);
    expect(response.json()).toMatchObject({ error: { code: 'portal_account_missing' } });
  });

  it('sends the portal sign-in link once the student is invited', async () => {
    const invited = await as(orgA.owner, 'POST', `/students/${studentId}/portal-invite`);
    expect(invited.statusCode).toBe(200);
    const response = await as(orgA.owner, 'POST', `${base()}/upload-link`);
    expect(response.json<{ text: string }>().text).toContain(`/sign-in/${orgA.orgId}`);
    const conversation = await as(orgA.owner, 'GET', base());
    expect(conversation.json()).toMatchObject({
      documentReceived: false,
      link: { kind: 'student', id: studentId },
    });
  });

  it('refuses a suggestion before the student agreed to AI reading', async () => {
    const response = await as(orgA.owner, 'POST', `${base()}/suggestions`, { kind: 'reply' });
    expect(response.json()).toMatchObject({ error: { code: 'ai_consent_missing' } });
    expect(modelEndpoint.calls).toBe(0);
  });

  it('drafts a reply as a job, marked AI-produced, and B cannot read it', async () => {
    const consent = await as(orgA.owner, 'POST', `/students/${studentId}/consents`, consentBody);
    expect(consent.statusCode).toBe(200);
    const requested = await as(orgA.counsellor, 'POST', `${base()}/suggestions`, { kind: 'reply' });
    expect(requested.json<{ suggestionId: string; status: string }>().status).toBe('queued');
    const url = `${base()}/suggestions/${requested.json<{ suggestionId: string; status: string }>().suggestionId}`;

    const waiting = await as(orgA.counsellor, 'GET', url);
    expect(waiting.json()).toMatchObject({ status: 'queued', text: null });
    await session.runJobs(orgA.orgId);
    const ready = await as(orgA.counsellor, 'GET', url);
    expect(ready.json()).toMatchObject({
      status: 'ready',
      outcome: 'reply',
      text: SYNTHETIC_DRAFT,
      aiProduced: true,
    });
    expect(modelEndpoint.calls).toBe(1);

    const fromB = await as(
      orgB.owner,
      'GET',
      `/inbox/conversations/${conversationB}/suggestions/${requested.json<{ suggestionId: string; status: string }>().suggestionId}`,
    );
    expect(fromB.json()).toMatchObject({ error: { code: 'not_found' } });
  });
});

describe('a number’s templates in settings', () => {
  const listUrl = (channelAccountId: string, extra = '') =>
    `/settings/whatsapp/templates?channelAccountId=${channelAccountId}${extra}`;

  beforeAll(async () => {
    for (const [org, channelAccountId] of [
      [orgA, channelA],
      [orgB, channelB],
    ] as const) {
      await as(org.owner, 'POST', '/settings/whatsapp/templates/sync', { channelAccountId });
      await session.runJobs(org.orgId);
    }
  });

  it('are not found for organisation B’s number when organisation A asks', async () => {
    const response = await as(orgA.owner, 'GET', listUrl(channelB));
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } });
    const own = await as(orgB.owner, 'GET', listUrl(channelB));
    expect(own.json<{ items: unknown[] }>().items).toHaveLength(2);
  });

  it('come a page at a time by name, and a counsellor may read them', async () => {
    const first = await as(orgA.counsellor, 'GET', listUrl(channelA, '&limit=1'));
    const firstPage = first.json<{ items: { name: string }[]; nextCursor: string | null }>();
    expect(firstPage.items.map((item) => item.name)).toEqual(['synthetic_follow_up']);
    const cursor = encodeURIComponent(firstPage.nextCursor ?? '');
    const second = await as(orgA.counsellor, 'GET', listUrl(channelA, `&limit=1&cursor=${cursor}`));
    expect(second.json()).toMatchObject({
      items: [{ name: 'synthetic_pending', status: 'pending', wordingWarning: [] }],
      nextCursor: null,
    });
  });
});

describe('logs', () => {
  it('hold no message text, draft, name or number', () => {
    const text = logs.lines.join('\n');
    expect(text).not.toContain(SYNTHETIC_REPLY_TEXT);
    expect(text).not.toContain(SYNTHETIC_DRAFT);
    expect(text).not.toContain(SYNTHETIC.studentName);
    expect(text).not.toContain('Hello Synthetic');
  });
});
