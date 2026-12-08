import { describe, expect, it } from 'vitest';
import { MAX_MESSAGE_TEXT_LENGTH, parseMetaWebhook } from './webhook-payload';
import {
  syntheticDelivery,
  SYNTHETIC_NUMBER_ID,
  SYNTHETIC_WA_ID,
} from '../../test/synthetic-whatsapp';

describe('parseMetaWebhook', () => {
  it('reads a text message with the sender’s profile name', () => {
    const { batches, skipped } = parseMetaWebhook(
      syntheticDelivery({ messages: [{ id: 'wamid.1', type: 'text', text: 'Synthetic hello' }] }),
    );
    expect(skipped).toBe(0);
    expect(batches.get(SYNTHETIC_NUMBER_ID)?.messages).toEqual([
      {
        metaMessageId: 'wamid.1',
        fromWaId: SYNTHETIC_WA_ID,
        profileName: 'Synthetic Student Zero',
        type: 'text',
        text: 'Synthetic hello',
        mediaMimeType: null,
        mediaSizeBytes: null,
        sentAt: '2026-12-09T00:00:00.000Z',
      },
    ]);
  });

  it.each([
    ['document', 'document', 'application/pdf'],
    ['image', 'image', 'image/jpeg'],
    ['audio', 'audio', 'audio/ogg; codecs=opus'],
  ] as const)('records a %s by its type only, never its file', (metaType, type, mime) => {
    const { batches } = parseMetaWebhook(
      syntheticDelivery({ messages: [{ id: 'wamid.2', type: metaType, mimeType: mime }] }),
    );
    expect(batches.get(SYNTHETIC_NUMBER_ID)?.messages[0]).toMatchObject({
      type,
      text: null,
      mediaMimeType: mime,
    });
  });

  it.each(['sticker', 'location', 'reaction', 'unsupported'])(
    'records a %s message as other',
    (metaType) => {
      const { batches } = parseMetaWebhook(
        syntheticDelivery({ messages: [{ id: 'wamid.3', type: metaType }] }),
      );
      expect(batches.get(SYNTHETIC_NUMBER_ID)?.messages[0]?.type).toBe('other');
    },
  );

  it('cuts text at WhatsApp’s limit instead of dropping the message', () => {
    const long = 'x'.repeat(MAX_MESSAGE_TEXT_LENGTH + 10);
    const { batches } = parseMetaWebhook(
      syntheticDelivery({ messages: [{ id: 'wamid.4', type: 'text', text: long }] }),
    );
    expect(batches.get(SYNTHETIC_NUMBER_ID)?.messages[0]?.text).toHaveLength(
      MAX_MESSAGE_TEXT_LENGTH,
    );
  });

  it('reads delivery statuses with Meta’s error code', () => {
    const { batches } = parseMetaWebhook(
      syntheticDelivery({
        statuses: [
          { id: 'wamid.out.1', status: 'delivered' },
          { id: 'wamid.out.2', status: 'failed', errorCode: 131047 },
        ],
      }),
    );
    expect(batches.get(SYNTHETIC_NUMBER_ID)?.statuses).toEqual([
      {
        metaMessageId: 'wamid.out.1',
        state: 'delivered',
        at: '2026-12-09T00:00:00.000Z',
        errorCode: null,
      },
      {
        metaMessageId: 'wamid.out.2',
        state: 'failed',
        at: '2026-12-09T00:00:00.000Z',
        errorCode: 131047,
      },
    ]);
  });

  it('skips an item it cannot read and keeps the rest', () => {
    const delivery = syntheticDelivery({
      messages: [
        { id: 'wamid.5', type: 'text', text: 'kept' },
        { id: 'wamid.6', type: 'text', text: 'bad sender', from: 'not-a-number' },
      ],
    });
    const { batches, skipped } = parseMetaWebhook(delivery);
    expect(batches.get(SYNTHETIC_NUMBER_ID)?.messages.map((m) => m.metaMessageId)).toEqual([
      'wamid.5',
    ]);
    expect(skipped).toBe(1);
  });

  it('skips changes on other fields', () => {
    const { batches, skipped } = parseMetaWebhook({
      object: 'whatsapp_business_account',
      entry: [{ changes: [{ field: 'message_template_status_update', value: {} }] }],
    });
    expect(batches.size).toBe(0);
    expect(skipped).toBe(1);
  });

  it.each([
    ['not an object', 'text'],
    ['another product', { object: 'page', entry: [] }],
    ['no entries', { object: 'whatsapp_business_account' }],
  ])('reads nothing from a body that is %s', (_label, body) => {
    const { batches, skipped } = parseMetaWebhook(body);
    expect(batches.size).toBe(0);
    expect(skipped).toBe(1);
  });

  it('keeps each phone number’s changes apart', () => {
    const delivery = syntheticDelivery({ messages: [{ id: 'wamid.7', type: 'text', text: 'a' }] });
    const other = syntheticDelivery({
      phoneNumberId: '900000000000009',
      messages: [{ id: 'wamid.8', type: 'text', text: 'b' }],
    });
    const { batches } = parseMetaWebhook({
      object: 'whatsapp_business_account',
      entry: [...delivery.entry, ...other.entry],
    });
    expect([...batches.keys()].sort()).toEqual([SYNTHETIC_NUMBER_ID, '900000000000009'].sort());
  });
});
