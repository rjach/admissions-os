import { z } from 'zod';

/**
 * JSON Schema keywords the provider's structured output does not accept.
 * Source: claude-api skill, shared/tool-use-concepts.md, "JSON Schema Limitations",
 * read 6 December 2026. The full Zod schema still checks them on the answer.
 */
const UNSUPPORTED_KEYWORDS = new Set([
  '$schema',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minItems',
  'maxItems',
]);

/**
 * Converts an output schema into the JSON Schema sent as the response format.
 *
 * @param schema - The purpose's Zod output schema
 * @returns A JSON Schema without the keywords the provider rejects
 */
export function toProviderJsonSchema(schema: z.ZodType): Record<string, unknown> {
  return stripUnsupported(z.toJSONSchema(schema, { io: 'output' })) as Record<string, unknown>;
}

function stripUnsupported(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripUnsupported);
  if (typeof node !== 'object' || node === null) return node;
  return Object.fromEntries(
    Object.entries(node)
      .filter(([key]) => !UNSUPPORTED_KEYWORDS.has(key))
      .map(([key, value]) => [key, stripUnsupported(value)]),
  );
}
