import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { PackLibrary } from '@aos/shared/packs';
import { AI_PURPOSES, type AiGatewayDeps } from '../ai';
import { loadPackLibrary } from '../../platform/packs/load-packs';
import { fakeJobRun } from '../../test/fake-job-context';
import { auditActionsOf, flexibleFakeDatabase } from '../../test/fake-tenant';
import { DOCUMENTATION_OFFICER_REFERRAL, whatsAppAssistJob } from './assist-job';
import { PACK_NOT_CURRENT } from './assistance-input';

const PACKS_DIRECTORY = fileURLToPath(new URL('../../../../../packs', import.meta.url));
const SUGGESTION = '555555555555555555555555';
const CONVERSATION = '666666666666666666666666';
const STUDENT = '888888888888888888888888';
const AI_RUN = '999999999999999999999999';
const NOW = new Date('2026-12-09T06:00:00.000Z');

let packs: PackLibrary;

beforeAll(async () => {
  packs = await loadPackLibrary(PACKS_DIRECTORY);
});

function aiDeps(answer: unknown, overrides: Partial<AiGatewayDeps> = {}) {
  const complete = vi.fn(() =>
    Promise.resolve({
      text: JSON.stringify(answer),
      stopReason: 'end_turn' as const,
      inputTokens: 2_000,
      outputTokens: 300,
    }),
  );
  const deps: AiGatewayDeps = {
    registry: AI_PURPOSES,
    config: {
      models: {
        fast: {
          id: 'claude-haiku-5-5',
          price: { inputCentsPerMillion: 10, outputCentsPerMillion: 50 },
        },
        strong: {
          id: 'claude-opus-5-5',
          price: { inputCentsPerMillion: 400, outputCentsPerMillion: 2000 },
        },
      },
      disabledPurposes: new Set(),
      monthlyBudgetMinorUnits: 1_000_000,
    },
    provider: { complete },
    runs: {
      reserve: () => Promise.resolve(true),
      settle: () => Promise.resolve(),
      record: () => Promise.resolve(AI_RUN),
      committedSpend: () => Promise.resolve(0),
    },
    isKillSwitchOn: () => Promise.resolve(false),
    hasAiConsent: () => Promise.resolve(true),
    now: () => NOW,
    ...overrides,
  };
  return { deps, complete };
}

interface Options {
  kind?: 'reply' | 'summary';
  status?: string;
  linkedStudent?: string | null;
  messages?: { direction: string; type: string; text: string | null }[];
  preferredLanguage?: 'en' | 'ne';
  destinationCountry?: string | null;
}

function setUp(ai: AiGatewayDeps | undefined, options: Options = {}) {
  const fake = flexibleFakeDatabase();
  fake.tenant.inboxSuggestion?.findUnique?.mockResolvedValue({
    id: SUGGESTION,
    conversationId: CONVERSATION,
    studentId: STUDENT,
    kind: options.kind ?? 'reply',
    status: options.status ?? 'queued',
  });
  fake.tenant.conversation?.findUnique?.mockResolvedValue({
    studentId: options.linkedStudent === undefined ? STUDENT : options.linkedStudent,
  });
  fake.tenant.message?.findMany?.mockResolvedValue(
    options.messages ?? [
      { direction: 'inbound', type: 'text', text: 'What is the file fee?' },
      { direction: 'outbound', type: 'text', text: 'Hello from your counsellor.' },
    ],
  );
  fake.tenant.student?.findUniqueOrThrow?.mockResolvedValue({
    preferredLanguage: options.preferredLanguage ?? 'en',
    destinationCountry:
      options.destinationCountry === undefined ? 'AU' : options.destinationCountry,
  });
  const job = whatsAppAssistJob({ ai, packs });
  return { fake, ...fakeJobRun(job, fake, { payload: { suggestionId: SUGGESTION }, now: NOW }) };
}

/** What the model was sent, with JSON escapes undone so blocks read as the prompt does. */
function sentText(complete: ReturnType<typeof aiDeps>['complete']): string {
  return JSON.stringify(complete.mock.calls[0]).replaceAll('\\n', '\n').replaceAll('\\"', '"');
}

function stored(fake: ReturnType<typeof setUp>['fake']) {
  return fake.tenant.inboxSuggestion?.updateMany?.mock.calls[0]?.[0] as {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  };
}

describe('whatsapp.assist', () => {
  it('stores a drafted reply with its AI run, only while still queued, and audits it', async () => {
    const { deps } = aiDeps({
      outcome: 'reply',
      reply: 'The synthetic file fee is listed in your fee schedule.',
      declineReason: null,
      instructionsFound: false,
    });
    const { fake, completeIn, run } = setUp(deps);
    await run();
    expect(stored(fake)).toEqual({
      where: { id: SUGGESTION, status: 'queued' },
      data: {
        status: 'ready',
        outcome: 'reply',
        text: 'The synthetic file fee is listed in your fee schedule.',
        declineReason: null,
        instructionsFound: false,
        aiRunId: AI_RUN,
        messagesRead: 2,
        packVersions: [
          expect.objectContaining({ code: 'np', status: 'draft' }),
          expect.objectContaining({ code: 'au', status: 'draft' }),
          expect.objectContaining({ code: 'np-au', status: 'draft' }),
        ],
        completedAt: NOW,
      },
    });
    expect(auditActionsOf(fake.tenant)).toEqual(['inbox_suggestion.ready']);
    expect(completeIn).toHaveBeenCalledOnce();
  });

  it('sends the oldest message first, with the fee schedule and the pack requirements', async () => {
    const { deps, complete } = aiDeps({
      outcome: 'reply',
      reply: 'A synthetic reply.',
      declineReason: null,
      instructionsFound: false,
    });
    const { run } = setUp(deps);
    await run();
    const sent = JSON.stringify(complete.mock.calls[0]);
    expect(sent.indexOf('Hello from your counsellor.')).toBeLessThan(
      sent.indexOf('What is the file fee?'),
    );
    expect(sent).toContain('No fee schedule');
  });

  it('asks for an English draft even for a student who prefers Nepali', async () => {
    const { deps, complete } = aiDeps({
      outcome: 'reply',
      reply: 'A synthetic reply.',
      declineReason: null,
      instructionsFound: false,
    });
    const { run } = setUp(deps, { preferredLanguage: 'ne' });
    await run();
    expect(sentText(complete)).toMatch(/field="language"[^>]*>\nen\n/);
  });

  it('tells the model to name no document while a pack is a draft', async () => {
    const { deps, complete } = aiDeps({
      outcome: 'reply',
      reply: 'A synthetic reply.',
      declineReason: null,
      instructionsFound: false,
    });
    const { run } = setUp(deps);
    await run();
    const sent = sentText(complete);
    expect(sent).toContain(PACK_NOT_CURRENT);
    expect(sent).not.toContain('- Passport');
  });

  it('stores no packs on a summary', async () => {
    const { deps } = aiDeps({ inputUsable: true, instructionsFound: false, summary: 'Synthetic.' });
    const { fake, run } = setUp(deps, { kind: 'summary' });
    await run();
    expect(stored(fake).data).toMatchObject({ packVersions: [] });
  });

  it('answers a visa chances question with the fixed referral, never model text', async () => {
    const { deps } = aiDeps({
      outcome: 'refer_to_documentation_officer',
      reply: null,
      declineReason: null,
      instructionsFound: false,
    });
    const { fake, run } = setUp(deps);
    await run();
    expect(stored(fake).data).toMatchObject({
      outcome: 'refer_to_documentation_officer',
      text: DOCUMENTATION_OFFICER_REFERRAL,
    });
  });

  it('stores a summary', async () => {
    const { deps } = aiDeps({
      inputUsable: true,
      instructionsFound: false,
      summary: 'The contact asked about the synthetic file fee.',
    });
    const { fake, run } = setUp(deps, { kind: 'summary' });
    await run();
    expect(stored(fake).data).toMatchObject({
      outcome: 'summary',
      text: 'The contact asked about the synthetic file fee.',
    });
  });

  it('declines a summary of pasted document content with its own reason', async () => {
    const { deps } = aiDeps({ inputUsable: false, instructionsFound: false, summary: null });
    const { fake, run } = setUp(deps, { kind: 'summary' });
    await run();
    expect(stored(fake).data).toMatchObject({
      status: 'ready',
      outcome: 'declined',
      text: null,
      declineReason: 'document_content',
    });
  });

  it.each([
    ['no consent', { hasAiConsent: () => Promise.resolve(false) }, 'consent_missing'],
    ['the kill switch', { isKillSwitchOn: () => Promise.resolve(true) }, 'turned_off'],
    ['no provider', { provider: undefined }, 'not_set_up'],
  ] as const)('fails with a code for %s', async (_label, overrides, code) => {
    const { deps } = aiDeps({}, overrides);
    const { fake, run } = setUp(deps);
    await run();
    expect(stored(fake).data).toMatchObject({ status: 'failed', failureCode: code });
    expect(auditActionsOf(fake.tenant)).toEqual(['inbox_suggestion.failed']);
  });

  it('fails as answer_not_usable when the model answers outside the schema', async () => {
    const { deps } = aiDeps({ outcome: 'reply', reply: null });
    const { fake, run } = setUp(deps);
    await run();
    expect(stored(fake).data).toMatchObject({ failureCode: 'answer_not_usable' });
  });

  it('fails as not_set_up when the server has no AI', async () => {
    const { fake, run } = setUp(undefined);
    await run();
    expect(stored(fake).data).toMatchObject({ failureCode: 'not_set_up' });
  });

  it('fails without calling the model when the conversation was relinked to another student', async () => {
    const { deps, complete } = aiDeps({});
    const { fake, run } = setUp(deps, { linkedStudent: '777777777777777777777777' });
    await run();
    expect(complete).not.toHaveBeenCalled();
    expect(stored(fake).data).toMatchObject({ failureCode: 'not_linked_to_student' });
  });

  it('fails as nothing_to_read for a conversation with no text', async () => {
    const { deps, complete } = aiDeps({});
    const { fake, run } = setUp(deps, { messages: [] });
    await run();
    expect(complete).not.toHaveBeenCalled();
    expect(stored(fake).data).toMatchObject({ failureCode: 'nothing_to_read' });
  });

  it('ends without work for a suggestion already answered', async () => {
    const { deps, complete } = aiDeps({});
    const { fake, completeIn, run } = setUp(deps, { status: 'ready' });
    await run();
    expect(complete).not.toHaveBeenCalled();
    expect(fake.tenant.inboxSuggestion?.updateMany).not.toHaveBeenCalled();
    expect(completeIn).toHaveBeenCalledOnce();
  });

  it('logs IDs and codes, never the conversation or the draft', async () => {
    const { deps } = aiDeps({
      outcome: 'reply',
      reply: 'A synthetic reply.',
      declineReason: null,
      instructionsFound: false,
    });
    const { logger, run } = setUp(deps);
    await run();
    const logged = JSON.stringify(logger.info.mock.calls);
    expect(logged).not.toContain('file fee');
    expect(logged).not.toContain('A synthetic reply.');
  });
});
