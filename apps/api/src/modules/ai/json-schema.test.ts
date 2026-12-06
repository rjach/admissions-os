import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { toProviderJsonSchema } from './json-schema';

describe('toProviderJsonSchema', () => {
  it('keeps the shape and drops constraints the provider rejects', () => {
    const schema = z.strictObject({
      decision: z.enum(['in_scope', 'declined']),
      note: z.string().min(1).max(300),
      reason: z.string().max(10).nullable(),
      items: z.array(z.number().int().min(0)).max(3),
    });
    expect(toProviderJsonSchema(schema)).toEqual({
      type: 'object',
      properties: {
        decision: { type: 'string', enum: ['in_scope', 'declined'] },
        note: { type: 'string' },
        reason: { anyOf: [{ type: 'string' }, { type: 'null' }] },
        items: { type: 'array', items: { type: 'integer' } },
      },
      required: ['decision', 'note', 'reason', 'items'],
      additionalProperties: false,
    });
  });
});
