import * as z from 'zod/mini';
import { EmailSchema, PersonNameSchema } from './auth';
import { ObjectIdSchema } from './ids';
import { ROLES } from './permissions';

export const MEMBERSHIP_STATUSES = ['invited', 'active', 'deactivated'] as const;

/**
 * Roles that can be given through an invite or a role change. Ownership is
 * not handed out this way: it is set when an organisation is created.
 */
export const ASSIGNABLE_ROLES = [
  'branch_manager',
  'counsellor',
  'documentation_officer',
  'finance',
  'front_desk',
] as const satisfies readonly (typeof ROLES)[number][];

const MAX_BRANCHES_PER_MEMBER = 50;

export const MemberSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.enum(ROLES),
  status: z.enum(MEMBERSHIP_STATUSES),
  branchIds: z.array(z.string()),
});

export const MemberParamsSchema = z.strictObject({ memberId: ObjectIdSchema });

export const InviteMemberBodySchema = z.strictObject({
  email: EmailSchema,
  name: PersonNameSchema,
  role: z.enum(ASSIGNABLE_ROLES),
  branchIds: z.array(ObjectIdSchema).check(z.maxLength(MAX_BRANCHES_PER_MEMBER)),
});

/** The invite link is returned once, to the person who created it. It is never stored. */
export const InviteMemberResultSchema = z.object({
  memberId: z.string(),
  inviteUrl: z.string(),
});

export const ChangeMemberRoleBodySchema = z.strictObject({ role: z.enum(ASSIGNABLE_ROLES) });

export const MemberChangeResultSchema = z.object({ memberId: z.string() });

export type Member = z.infer<typeof MemberSchema>;
export type InviteMemberBody = z.infer<typeof InviteMemberBodySchema>;
