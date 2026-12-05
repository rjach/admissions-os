import * as z from 'zod/mini';

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;
const MIN_PAGE_SIZE = 1;
const WHOLE_NUMBER_STEP = 1;

/**
 * Query string for every list endpoint. Cursor based, because skipping rows
 * gets slower as a collection grows and a cursor does not.
 */
export const PageQuerySchema = z.strictObject({
  cursor: z.optional(z.string().check(z.minLength(1))),
  limit: z._default(
    z.coerce
      .number()
      .check(z.multipleOf(WHOLE_NUMBER_STEP), z.gte(MIN_PAGE_SIZE), z.lte(MAX_PAGE_SIZE)),
    DEFAULT_PAGE_SIZE,
  ),
});

export type PageQuery = z.infer<typeof PageQuerySchema>;

/**
 * Builds the response schema for a list endpoint.
 *
 * @param item - Schema of one row
 * @returns Schema of a page: the rows and the cursor for the next page, or null at the end
 */
export function pageOf<TItem extends z.ZodMiniType>(item: TItem) {
  return z.object({
    items: z.array(item),
    nextCursor: z.nullable(z.string()),
  });
}
