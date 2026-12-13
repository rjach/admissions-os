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
  inviteUrl: z.optional(z.string()),
  emailStatus: z.optional(z.enum(['queued', 'accepted', 'rejected', 'unknown'])),
});

export const ChangeMemberRoleBodySchema = z.strictObject({ role: z.enum(ASSIGNABLE_ROLES) });

export const MemberChangeResultSchema = z.object({ memberId: z.string() });

export type Member = z.infer<typeof MemberSchema>;
export type InviteMemberBody = z.infer<typeof InviteMemberBodySchema>;

/** An active colleague, for picking a person by name. No email: that is for the team screen. */
export const MemberDirectoryEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(ROLES),
  branchIds: z.array(z.string()),
  /**
   * Whether the staff register holds a degree or training record for them
   * (Release 1, area 7). The counsellor picker shows a note beside a name
   * without one; nothing is blocked.
   */
  hasQualificationRecord: z.optional(z.boolean()),
});

/** Moves a member's students, open leads, open tasks and WhatsApp conversations to another active member. */
export const ReassignWorkBodySchema = z.strictObject({ toMemberId: ObjectIdSchema });

export const ReassignWorkResultSchema = z.object({
  memberId: z.string(),
  students: z.number(),
  leads: z.number(),
  tasks: z.number(),
  /** WhatsApp conversations that were assigned to the leaver. */
  conversations: z.number(),
});

export type MemberDirectoryEntry = z.infer<typeof MemberDirectoryEntrySchema>;

/** The offices a member works in. Replaces the list. Branch scope follows from it. */
export const SetMemberBranchesBodySchema = z.strictObject({
  branchIds: z.array(ObjectIdSchema).check(z.maxLength(MAX_BRANCHES_PER_MEMBER)),
});
