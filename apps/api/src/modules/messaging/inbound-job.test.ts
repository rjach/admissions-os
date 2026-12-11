import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { runWithContext } from '../../platform/context';
import type { TenantDb } from '../../platform/db/database';
import { deriveFieldKey } from '../../platform/field-encryption';
import { JobError, systemActor, type JobContext, type JobPayload } from '../../platform/jobs';
import { auditActionsOf, flexibleFakeDatabase } from '../../test/fake-tenant';
import { BRANCH, ORG } from '../../test/route-contract';
import { whatsAppInboundJob } from './inbound-job';
import type { InboundBatch } from './webhook-payload';
import { sealBatch } from './webhook.service';

const JOB = '444444444444444444444444';
const EVENT = '666666666666666666666666';
const CHANNEL = '777777777777777777777777';
const CONVERSATION = '888888888888888888888888';
const NOW = new Date('2026-12-09T06:00:00.000Z');
const fieldKey = deriveFieldKey(randomBytes(32));

const BATCH: InboundBatch = {
  messages: [
    {
      metaMessageId: 'wamid.1',
      fromWaId: '0009800000001',
      profileName: null,
      type: 'text',
      text: 'Synthetic hello',
      mediaMimeType: null,
      mediaSizeBytes: null,
      sentAt: '2026-12-09T05:00:00.000Z',
    },
  ],
  statuses: [],
};

function setUp(event: Record<string, unknown> | null) {
  const fake = flexibleFakeDatabase();
  fake.tenant.whatsAppWebhookEvent?.findUnique?.mockResolvedValue(event);
  fake.tenant.channelAccount?.findUnique?.mockResolvedValue({ id: CHANNEL, branchId: BRANCH });
  fake.tenant.conversation?.findMany?.mockResolvedValue([
    { id: CONVERSATION, contactWaId: '0009800000001', lastInboundAt: null, lastMessageAt: NOW },
  ]);
  fake.tenant.message?.findMany
    ?.mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ id: 'message-1' }]);
  const completeIn = vi.fn(() => Promise.resolve());
  const context: JobContext<JobPayload<'eventId'>> = {
    job: { id: JOB, kind: 'whatsapp.inbound', orgId: ORG, attempt: 1, maxAttempts: 5 },
    payload: { eventId: EVENT },
    enqueuedByUserId: null,
    actor: systemActor(ORG),
    db: fake.tenant as unknown as TenantDb,
    requestId: `job:${JOB}`,
    now: () => NOW,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    signal: new AbortController().signal,
    completeIn,
    holdLeaseIn: vi.fn(() => Promise.resolve()),
  };
  const job = whatsAppInboundJob({ fieldKey });
  const run = () =>
    runWithContext({ requestId: context.requestId, actor: context.actor }, () =>
      job.run(context as JobContext<JobPayload<string>>),
    );
  return { fake, context, completeIn, run };
}

const pendingEvent = () => ({
  id: EVENT,
  channelAccountId: CHANNEL,
  batchSealed: sealBatch(fieldKey, BATCH, ORG),
  processedAt: null,
});

describe('whatsapp.inbound', () => {
  it('writes the message, clears the sealed batch and audits, with the job’s end', async () => {
    const { fake, completeIn, run } = setUp(pendingEvent());
    await run();
    expect(fake.tenant.message?.createMany).toHaveBeenCalledTimes(1);
    expect(fake.tenant.whatsAppWebhookEvent?.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { batchSealed: { unset: true }, processedAt: NOW } }),
    );
    expect(auditActionsOf(fake.tenant)).toEqual(['whatsapp_message.receive']);
    expect(completeIn).toHaveBeenCalledTimes(1);
  });

  it('logs counts and IDs, never the text', async () => {
    const { context, run } = setUp(pendingEvent());
    await run();
    const logged = JSON.stringify(vi.mocked(context.logger.info).mock.calls);
    expect(logged).toContain(EVENT);
    expect(logged).not.toContain('Synthetic hello');
    expect(logged).not.toContain('0009800000001');
  });

  it('ends at once for an event already processed', async () => {
    const { fake, completeIn, run } = setUp({ ...pendingEvent(), processedAt: NOW });
    await run();
    expect(fake.tenant.message?.createMany).not.toHaveBeenCalled();
    expect(completeIn).toHaveBeenCalledTimes(1);
  });

  it('fails without retry when the event is gone', async () => {
    const { run } = setUp(null);
    await expect(run()).rejects.toMatchObject({ code: 'event_missing', retry: false });
  });

  it('fails and reports a batch that does not open', async () => {
    const { run } = setUp({ ...pendingEvent(), batchSealed: 'v1.bad.bad.bad' });
    const failure = await run().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(JobError);
    expect(failure).toMatchObject({ code: 'batch_invalid', retry: false, report: true });
  });

  it('retries when another job created the same lead or conversation first', async () => {
    const { fake, run } = setUp(pendingEvent());
    fake.tenant.message?.createMany?.mockRejectedValue(
      Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }),
    );
    await expect(run()).rejects.toMatchObject({ code: 'write_race', retry: true });
  });
});
