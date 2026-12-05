import * as z from 'zod/mini';

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/;

/** A MongoDB ObjectId as a lowercase hex string. */
export const ObjectIdSchema = z
  .string()
  .check(z.regex(OBJECT_ID_PATTERN, 'Expected a 24-character id'));

// Branded so an organisation id cannot be passed where a user id is expected.
export const OrgIdSchema = ObjectIdSchema.brand<'OrgId'>();
export const UserIdSchema = ObjectIdSchema.brand<'UserId'>();
export const BranchIdSchema = ObjectIdSchema.brand<'BranchId'>();

export type OrgId = z.infer<typeof OrgIdSchema>;
export type UserId = z.infer<typeof UserIdSchema>;
export type BranchId = z.infer<typeof BranchIdSchema>;
