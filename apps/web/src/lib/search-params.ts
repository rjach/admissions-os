import type * as z from 'zod/mini';

/**
 * Reads filters from the address, keeping each value that is valid and
 * dropping each that is not. A hand-edited or stale link then opens the
 * screen with fewer filters instead of an error.
 *
 * @param fields - One schema per search parameter
 * @param raw - The parsed query string from the router
 * @returns Only the valid values, each typed by its schema
 */
export function pickValidSearch<Fields extends Record<string, z.ZodMiniType>>(
  fields: Fields,
  raw: Record<string, unknown>,
): { [Key in keyof Fields]?: z.infer<Fields[Key]> } {
  const result: { [Key in keyof Fields]?: z.infer<Fields[Key]> } = {};
  for (const key of Object.keys(fields) as (keyof Fields & string)[]) {
    const schema = fields[key];
    if (!schema || raw[key] === undefined) continue;
    const parsed = schema.safeParse(raw[key]);
    if (parsed.success) result[key] = parsed.data as z.infer<Fields[typeof key]>;
  }
  return result;
}
