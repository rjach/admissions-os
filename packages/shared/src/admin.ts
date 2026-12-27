import * as z from 'zod/mini';
import { PLATFORM_ROLES } from './admin-permissions';
import { EmailSchema, NewPasswordSchema, PersonNameSchema } from './auth';
import { ObjectIdSchema } from './ids';
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from './pagination';
import { ORGANISATION_STATUSES } from './organisation';
import { DateOnlySchema } from './records';

/**
 * Contracts of the admin portal (docs/12-platform-admin.md). Everything the
 * portal shows is account data: IDs, counts, plan and billing state, the
 * owner contact. Nothing here may ever carry student data.
 */

const REASON_MIN_LENGTH = 5;
const REASON_MAX_LENGTH = 500;
const NAME_MAX_LENGTH = 200;
const SEARCH_MAX_LENGTH = 100;
const FLAG_KEY_MAX_LENGTH = 64;
const PLAN_CODE_MAX_LENGTH = 64;
const STAFF_INVITE_TOKEN_MAX_LENGTH = 200;
const ACTION_MAX_LENGTH = 64;
const MIN_PAGE_SIZE = 1;
const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/;
const PLAN_CODE_PATTERN = /^[a-z0-9-]+$/;
const ACTION_PATTERN = /^[a-z_]+(\.[a-z_]+)*$/;
/** `ai.document_reading`, `ai.inbox_assistance`. Lower case, dot-separated. */
const FLAG_KEY_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z0-9_-]+)*$/;

/** Why an admin is doing this. Required on every change and kept in the admin audit log. */
export const ReasonSchema = z
  .string()
  .check(z.trim(), z.minLength(REASON_MIN_LENGTH), z.maxLength(REASON_MAX_LENGTH));

const OrganisationNameSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(NAME_MAX_LENGTH));

export const CountryCodeSchema = z
  .string()
  .check(z.regex(COUNTRY_CODE_PATTERN, 'Expected a two-letter country code'));

export const PlanCodeSchema = z
  .string()
  .check(z.regex(PLAN_CODE_PATTERN), z.maxLength(PLAN_CODE_MAX_LENGTH));

export const FlagKeySchema = z
  .string()
  .check(
    z.regex(FLAG_KEY_PATTERN, 'Expected a key such as ai.document_extraction'),
    z.maxLength(FLAG_KEY_MAX_LENGTH),
  );

const PlatformRolesSchema = z.array(z.enum(PLATFORM_ROLES)).check(
  z.minLength(1),
  z.maxLength(PLATFORM_ROLES.length),
  z.refine((roles) => new Set(roles).size === roles.length, 'Each role once'),
);

const pageSize = z._default(
  z.coerce.number().check(z.int(), z.gte(MIN_PAGE_SIZE), z.lte(MAX_PAGE_SIZE)),
  DEFAULT_PAGE_SIZE,
);
const cursor = z.optional(ObjectIdSchema);

export const OrganisationParamsSchema = z.strictObject({ organisationId: ObjectIdSchema });
export const StaffParamsSchema = z.strictObject({ staffId: ObjectIdSchema });

// ---------- Admin sign-in ----------

export const AdminSignInResultSchema = z.object({
  next: z.enum(['two_factor', 'enrol_two_factor']),
});

/** `<staffId>.<secret>`, from the fragment of the invite link. */
export const AcceptStaffInviteBodySchema = z.strictObject({
  token: z.string().check(z.minLength(1), z.maxLength(STAFF_INVITE_TOKEN_MAX_LENGTH)),
  name: PersonNameSchema,
  password: NewPasswordSchema,
});

// ---------- Admin users ----------

export const STAFF_STATUSES = ['invited', 'active', 'deactivated'] as const;

export const StaffMemberSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  roles: z.array(z.enum(PLATFORM_ROLES)),
  status: z.enum(STAFF_STATUSES),
  twoFactorEnabled: z.boolean(),
  createdAt: z.string(),
});

export const InviteStaffBodySchema = z.strictObject({
  email: EmailSchema,
  name: PersonNameSchema,
  roles: PlatformRolesSchema,
  reason: ReasonSchema,
});

/** The invite link is returned once. It is never stored or sent anywhere else. */
export const InviteStaffResultSchema = z.object({
  staffId: z.string(),
  inviteUrl: z.optional(z.string()),
  emailStatus: z.optional(z.enum(['queued', 'accepted', 'rejected', 'unknown'])),
});

export const ChangeStaffRolesBodySchema = z.strictObject({
  roles: PlatformRolesSchema,
  reason: ReasonSchema,
});

export const ReasonOnlyBodySchema = z.strictObject({ reason: ReasonSchema });

export const StaffChangeResultSchema = z.object({ staffId: z.string() });

// ---------- Plans ----------

export const PLAN_INTERVALS = ['month', 'year'] as const;
export const SUBSCRIPTION_STATUSES = ['trial', 'pilot', 'active'] as const;
export const PLAN_CHANGE_KINDS = ['initial', 'plan', 'custom_price', 'pilot_extension'] as const;
export const PLAN_CHANGE_EFFECTS = ['now', 'next_billing_date'] as const;

export const PlanSchema = z.object({
  code: z.string(),
  name: z.string(),
  priceMinorUnits: z.number(),
  currency: z.string(),
  interval: z.enum(PLAN_INTERVALS),
  includedSeats: z.nullable(z.number()),
  includedFilesPerMonth: z.nullable(z.number()),
  sourceNote: z.string(),
  active: z.boolean(),
});

export const PlanListSchema = z.object({ items: z.array(PlanSchema) });

export const SubscriptionSchema = z.object({
  planCode: z.string(),
  status: z.enum(SUBSCRIPTION_STATUSES),
  /** NPR: we bill only by NPR invoice. Custom prices are in it. */
  currency: z.string(),
  effectiveFrom: z.string(),
  nextBillingDate: z.string(),
  pendingPlanCode: z.nullable(z.string()),
  customPriceMinorUnits: z.nullable(z.number()),
  customPriceEndsAt: z.nullable(z.string()),
  trialEndsAt: z.nullable(z.string()),
  pilotEndsAt: z.nullable(z.string()),
});

/**
 * The subscription with each plan's display name beside its code, for the
 * admin portal and the organisation's billing page alike. A name is null only
 * when the plan record is missing; the screen then shows the code.
 */
export const NamedSubscriptionSchema = z.object({
  ...SubscriptionSchema.shape,
  planName: z.nullable(z.string()),
  pendingPlanName: z.nullable(z.string()),
});

export const PlanChangeSchema = z.object({
  id: z.string(),
  kind: z.enum(PLAN_CHANGE_KINDS),
  fromPlanCode: z.nullable(z.string()),
  /** Null when there was no earlier plan, or its record is missing. */
  fromPlanName: z.nullable(z.string()),
  toPlanCode: z.string(),
  /** Null only when the plan record is missing; the screen then shows the code. */
  toPlanName: z.nullable(z.string()),
  effect: z.enum(PLAN_CHANGE_EFFECTS),
  effectiveFrom: z.string(),
  customPriceMinorUnits: z.nullable(z.number()),
  customPriceEndsAt: z.nullable(z.string()),
  pilotEndsAt: z.nullable(z.string()),
  reason: z.string(),
  changedByStaffId: z.string(),
  at: z.string(),
});

export const ChangePlanBodySchema = z.strictObject({
  planCode: PlanCodeSchema,
  effect: z.enum(PLAN_CHANGE_EFFECTS),
  reason: ReasonSchema,
});

export const SetCustomPriceBodySchema = z.strictObject({
  priceMinorUnits: z.number().check(z.int(), z.gte(0)),
  endsOn: DateOnlySchema,
  reason: ReasonSchema,
});

export const ExtendPilotBodySchema = z.strictObject({
  pilotEndsOn: DateOnlySchema,
  reason: ReasonSchema,
});

export const PlanChangeResultSchema = z.object({
  organisationId: z.string(),
  planChangeId: z.string(),
});

// ---------- Tenants ----------

export const TenantListQuerySchema = z.strictObject({
  cursor,
  limit: pageSize,
  search: z.optional(z.string().check(z.trim(), z.minLength(1), z.maxLength(SEARCH_MAX_LENGTH))),
});

export const TenantSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  countryCode: z.string(),
  planCode: z.nullable(z.string()),
  subscriptionStatus: z.nullable(z.enum(SUBSCRIPTION_STATUSES)),
  branchCount: z.number(),
  activeMemberCount: z.number(),
  createdAt: z.string(),
});

export const TenantPageSchema = z.object({
  items: z.array(TenantSummarySchema),
  nextCursor: z.nullable(z.string()),
});

export const FEATURE_FLAG_SCOPES = ['global', 'tenant'] as const;

export const FeatureFlagSchema = z.object({
  id: z.string(),
  key: z.string(),
  scope: z.enum(FEATURE_FLAG_SCOPES),
  organisationId: z.nullable(z.string()),
  enabled: z.boolean(),
  updatedAt: z.string(),
});

export const AdminAuditEventSchema = z.object({
  id: z.string(),
  staffId: z.string(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string(),
  reason: z.nullable(z.string()),
  occurredAt: z.string(),
});

export const TenantDetailSchema = z.object({
  organisation: z.object({
    id: z.string(),
    name: z.string(),
    countryCode: z.string(),
    status: z.enum(ORGANISATION_STATUSES),
    createdAt: z.string(),
  }),
  /** The one person whose contact details the portal shows. No other member is named. */
  owner: z.nullable(
    z.object({ name: z.string(), email: z.string(), status: z.enum(STAFF_STATUSES) }),
  ),
  branches: z.array(z.object({ id: z.string(), name: z.string() })),
  activeMemberCount: z.number(),
  subscription: z.nullable(NamedSubscriptionSchema),
  planChanges: z.array(PlanChangeSchema),
  flags: z.array(FeatureFlagSchema),
  adminActions: z.array(AdminAuditEventSchema),
});

export const CreateTenantBodySchema = z.strictObject({
  organisationName: OrganisationNameSchema,
  countryCode: CountryCodeSchema,
  branchName: OrganisationNameSchema,
  planCode: PlanCodeSchema,
  status: z.enum(SUBSCRIPTION_STATUSES),
  /** Required for a trial; ignored otherwise. */
  trialEndsOn: z.optional(DateOnlySchema),
  /** Required for a pilot; ignored otherwise. */
  pilotEndsOn: z.optional(DateOnlySchema),
  ownerName: PersonNameSchema,
  ownerEmail: EmailSchema,
  reason: ReasonSchema,
});

/** Suspend or restore: the organisation and the status it now has. */
export const OrganisationStatusChangeResultSchema = z.object({
  organisationId: z.string(),
  status: z.enum(ORGANISATION_STATUSES),
});

/** The owner's invite link is returned once, to the admin who created the tenant. */
export const CreateTenantResultSchema = z.object({
  organisationId: z.string(),
  inviteUrl: z.optional(z.string()),
  emailStatus: z.optional(z.enum(['queued', 'accepted', 'rejected', 'unknown'])),
});

// ---------- Feature flags ----------

export const FlagListQuerySchema = z.strictObject({
  organisationId: z.optional(ObjectIdSchema),
  cursor,
  limit: pageSize,
});

export const FlagPageSchema = z.object({
  items: z.array(FeatureFlagSchema),
  nextCursor: z.nullable(z.string()),
});

/** The state of each feature in KNOWN_FEATURE_FLAGS, for everyone and, when asked, one tenant. */
export const KnownFlagsQuerySchema = z.strictObject({
  organisationId: z.optional(ObjectIdSchema),
});

export const KnownFlagStateSchema = z.object({
  key: z.string(),
  /** The flag for everyone; null when it was never set, which counts as off. */
  global: z.nullable(z.boolean()),
  /** The tenant's own flag; null when it was never set or no tenant was asked for. */
  tenant: z.nullable(z.boolean()),
  /** Whether the feature runs for the tenant; null when no tenant was asked for. */
  effective: z.nullable(z.boolean()),
});

export const KnownFlagListSchema = z.object({ items: z.array(KnownFlagStateSchema) });

export const SetFlagBodySchema = z.strictObject({
  key: FlagKeySchema,
  /** Absent for a global flag; the organisation for a tenant flag. */
  organisationId: z.optional(ObjectIdSchema),
  enabled: z.boolean(),
  reason: ReasonSchema,
});

export const SetFlagResultSchema = z.object({
  flagId: z.string(),
  organisationId: z.nullable(z.string()),
});

// ---------- Admin audit ----------

export const AdminAuditQuerySchema = z.strictObject({
  staffId: z.optional(ObjectIdSchema),
  action: z.optional(z.string().check(z.regex(ACTION_PATTERN), z.maxLength(ACTION_MAX_LENGTH))),
  cursor,
  limit: pageSize,
});

export const AdminAuditPageSchema = z.object({
  items: z.array(AdminAuditEventSchema),
  nextCursor: z.nullable(z.string()),
});

export const StaffPageSchema = z.object({
  items: z.array(StaffMemberSchema),
  nextCursor: z.nullable(z.string()),
});

export const StaffListQuerySchema = z.strictObject({ cursor, limit: pageSize });

export type AcceptStaffInviteBody = z.infer<typeof AcceptStaffInviteBodySchema>;
export type StaffMember = z.infer<typeof StaffMemberSchema>;
export type InviteStaffBody = z.infer<typeof InviteStaffBodySchema>;
export type Plan = z.infer<typeof PlanSchema>;
export type Subscription = z.infer<typeof SubscriptionSchema>;
export type PlanChange = z.infer<typeof PlanChangeSchema>;
export type ChangePlanBody = z.infer<typeof ChangePlanBodySchema>;
export type SetCustomPriceBody = z.infer<typeof SetCustomPriceBodySchema>;
export type ExtendPilotBody = z.infer<typeof ExtendPilotBodySchema>;
export type TenantListQuery = z.infer<typeof TenantListQuerySchema>;
export type OrganisationStatusChangeResult = z.infer<typeof OrganisationStatusChangeResultSchema>;
export type TenantSummary = z.infer<typeof TenantSummarySchema>;
export type TenantDetail = z.infer<typeof TenantDetailSchema>;
export type CreateTenantBody = z.infer<typeof CreateTenantBodySchema>;
export type FeatureFlag = z.infer<typeof FeatureFlagSchema>;
export type FlagListQuery = z.infer<typeof FlagListQuerySchema>;
export type KnownFlagsQuery = z.infer<typeof KnownFlagsQuerySchema>;
export type KnownFlagState = z.infer<typeof KnownFlagStateSchema>;
export type SetFlagBody = z.infer<typeof SetFlagBodySchema>;
export type AdminAuditEvent = z.infer<typeof AdminAuditEventSchema>;
export type AdminAuditQuery = z.infer<typeof AdminAuditQuerySchema>;
export type StaffListQuery = z.infer<typeof StaffListQuerySchema>;
