import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { PageQuerySchema } from './pagination';
import {
  DESTINATION_COUNTRIES,
  EmailOrNullSchema,
  FullNameSchema,
  IntakeSchema,
  MemberRefSchema,
  PhoneSchema,
  ShortTextSchema,
  STUDY_LEVELS,
  TimestampSchema,
  NoteTextSchema,
  PageLimitSchema,
  SearchTextSchema,
} from './records';
import type { StageMachine } from './stage-machine';

/** Leads: enquiries before a person becomes a student (`/leads`, `/leads/new`). */

export const LEAD_STAGES = ['new', 'contacted', 'qualified', 'converted', 'lost'] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

/** Where an enquiry came from. */
export const LEAD_SOURCES = [
  'walk_in',
  'phone',
  'whatsapp',
  'facebook',
  'website',
  'referral',
  'other',
] as const;

export const CONTACT_CHANNELS = ['phone', 'whatsapp', 'walk_in', 'email', 'other'] as const;

const CAMPAIGN_MAX_LENGTH = 100;
const LEAD_STAFF = ['owner', 'branch_manager', 'counsellor', 'front_desk'] as const;

/**
 * Lead stage changes. `converted` is reached only by converting the lead to a
 * student (`POST /leads/:leadId/convert`), never by a stage change, so it
 * appears here as a dead end. A lost lead that enquires again is reopened.
 */
export const LEAD_STAGE_MACHINE: StageMachine<LeadStage> = {
  new: [
    { to: 'contacted', roles: LEAD_STAFF },
    { to: 'qualified', roles: LEAD_STAFF },
    { to: 'lost', roles: LEAD_STAFF },
  ],
  contacted: [
    { to: 'qualified', roles: LEAD_STAFF },
    { to: 'lost', roles: LEAD_STAFF },
  ],
  qualified: [
    { to: 'contacted', roles: LEAD_STAFF },
    { to: 'lost', roles: LEAD_STAFF },
  ],
  lost: [{ to: 'contacted', roles: LEAD_STAFF }],
  converted: [],
};

/** Stages from which a lead may be converted to a student. */
export const CONVERTIBLE_LEAD_STAGES: readonly LeadStage[] = ['new', 'contacted', 'qualified'];

const CampaignSchema = z.string().check(z.trim(), z.minLength(1), z.maxLength(CAMPAIGN_MAX_LENGTH));

export const LeadParamsSchema = z.strictObject({ leadId: ObjectIdSchema });

export const LeadListQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  stage: z.optional(z.enum(LEAD_STAGES)),
  source: z.optional(z.enum(LEAD_SOURCES)),
  branchId: z.optional(ObjectIdSchema),
  ownerMemberId: z.optional(ObjectIdSchema),
});

/**
 * A search by name, phone or email, with the list's filters. Search text is
 * personal data, so it is sent in the body of a POST and never in a URL, and
 * each search is audited.
 */
export const LeadSearchBodySchema = z.strictObject({
  stage: z.optional(z.enum(LEAD_STAGES)),
  source: z.optional(z.enum(LEAD_SOURCES)),
  branchId: z.optional(ObjectIdSchema),
  ownerMemberId: z.optional(ObjectIdSchema),
  text: SearchTextSchema,
  cursor: z.optional(z.string().check(z.minLength(1))),
  limit: PageLimitSchema,
});

export const LeadListItemSchema = z.object({
  id: z.string(),
  fullName: z.string(),
  phone: z.string(),
  stage: z.enum(LEAD_STAGES),
  source: z.enum(LEAD_SOURCES),
  branchId: z.string(),
  owner: z.nullable(MemberRefSchema),
  lastContactAt: z.nullable(z.string()),
  nextAction: z.nullable(z.string()),
  nextActionDueAt: z.nullable(z.string()),
  createdAt: z.string(),
});

export const LeadSchema = z.object({
  ...LeadListItemSchema.shape,
  email: z.nullable(z.string()),
  campaign: z.nullable(z.string()),
  destinationCountry: z.nullable(z.enum(DESTINATION_COUNTRIES)),
  preferredIntake: z.nullable(z.string()),
  levelSought: z.nullable(z.enum(STUDY_LEVELS)),
  /** When someone first recorded a contact. The response time is this minus `createdAt`. */
  firstContactAt: z.nullable(z.string()),
  /** Set once the lead is converted. */
  studentId: z.nullable(z.string()),
  updatedAt: z.string(),
  /** Stages the signed-in person may move this lead to. */
  nextStages: z.array(z.enum(LEAD_STAGES)),
});

/** The board: one column per stage, with the count and the first rows of each. */
export const LeadBoardSchema = z.object({
  columns: z.array(
    z.object({
      stage: z.enum(LEAD_STAGES),
      count: z.number(),
      items: z.array(LeadListItemSchema),
    }),
  ),
});

export const LeadBoardQuerySchema = z.strictObject({
  branchId: z.optional(ObjectIdSchema),
  ownerMemberId: z.optional(ObjectIdSchema),
});

/** A walk-in or phone enquiry. */
export const CreateLeadBodySchema = z.strictObject({
  fullName: FullNameSchema,
  phone: PhoneSchema,
  email: z.optional(EmailOrNullSchema),
  source: z.enum(LEAD_SOURCES),
  campaign: z.optional(CampaignSchema),
  branchId: ObjectIdSchema,
  /** Omitted: a counsellor owns the lead they create; anyone else leaves it unassigned. */
  ownerMemberId: z.optional(ObjectIdSchema),
  destinationCountry: z.optional(z.enum(DESTINATION_COUNTRIES)),
  preferredIntake: z.optional(IntakeSchema),
  levelSought: z.optional(z.enum(STUDY_LEVELS)),
});

/**
 * `created: false` means the phone number already belongs to a lead in this
 * organisation, and no new lead was made: duplicates merge, never fork
 * (`docs/03-workflows.md`, step 1). `visible` says whether the caller may open it.
 */
export const CreateLeadResultSchema = z.object({
  leadId: z.string(),
  created: z.boolean(),
  visible: z.boolean(),
});

/** Send only what changes. `null` clears an optional field. */
export const UpdateLeadBodySchema = z
  .strictObject({
    fullName: z.optional(FullNameSchema),
    phone: z.optional(PhoneSchema),
    email: z.optional(EmailOrNullSchema),
    campaign: z.optional(z.nullable(CampaignSchema)),
    branchId: z.optional(ObjectIdSchema),
    destinationCountry: z.optional(z.nullable(z.enum(DESTINATION_COUNTRIES))),
    preferredIntake: z.optional(z.nullable(IntakeSchema)),
    levelSought: z.optional(z.nullable(z.enum(STUDY_LEVELS))),
    nextAction: z.optional(z.nullable(ShortTextSchema)),
    nextActionDueAt: z.optional(z.nullable(TimestampSchema)),
  })
  .check(z.refine((body) => Object.keys(body).length > 0, 'Send at least one field to change'));

export const ChangeLeadStageBodySchema = z.strictObject({ stage: z.enum(LEAD_STAGES) });

/** `null` leaves the lead unassigned. */
export const AssignLeadBodySchema = z.strictObject({ ownerMemberId: z.nullable(ObjectIdSchema) });

/** A call, message or visit. The summary is saved as a contact note on the lead. */
export const RecordLeadContactBodySchema = z.strictObject({
  channel: z.enum(CONTACT_CHANNELS),
  summary: z.optional(NoteTextSchema),
  nextAction: z.optional(z.nullable(ShortTextSchema)),
  nextActionDueAt: z.optional(z.nullable(TimestampSchema)),
});

/** Omitted: the lead's owner becomes the counsellor, or the person converting if they are one. */
export const ConvertLeadBodySchema = z.strictObject({
  counsellorMemberId: z.optional(ObjectIdSchema),
});

export const ConvertLeadResultSchema = z.object({ leadId: z.string(), studentId: z.string() });

export const LeadChangeResultSchema = z.object({ leadId: z.string() });

export type LeadListQuery = z.infer<typeof LeadListQuerySchema>;
export type LeadSearchBody = z.infer<typeof LeadSearchBodySchema>;
export type LeadListItem = z.infer<typeof LeadListItemSchema>;
export type Lead = z.infer<typeof LeadSchema>;
export type LeadBoard = z.infer<typeof LeadBoardSchema>;
export type CreateLeadBody = z.infer<typeof CreateLeadBodySchema>;
export type UpdateLeadBody = z.infer<typeof UpdateLeadBodySchema>;
export type RecordLeadContactBody = z.infer<typeof RecordLeadContactBodySchema>;
