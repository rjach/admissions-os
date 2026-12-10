import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';

/** Settings: the organisation and its offices (`/settings/organisation`, `/settings/branches`). */

/**
 * Whether an organisation's account is in use. Admissions OS suspends one for
 * non-payment or a terms breach (docs/12-platform-admin.md, "Suspension").
 */
export const ORGANISATION_STATUSES = ['active', 'suspended'] as const;
export type OrganisationStatus = (typeof ORGANISATION_STATUSES)[number];

const LEGAL_NAME_MAX_LENGTH = 200;
const LICENCE_NUMBER_MAX_LENGTH = 100;
const BRANCH_NAME_MAX_LENGTH = 100;
const ADDRESS_MAX_LENGTH = 300;
const VAT_NUMBER_MAX_LENGTH = 30;
/** How students pay the consultancy, as the owner writes it. Plain text. */
export const PAYMENT_INSTRUCTIONS_MAX_LENGTH = 2000;
// Letters, digits and hyphens. The format of a Nepali PAN or VAT number is not checked here:
// no sourced rule for it is in the packs yet.
const VAT_NUMBER_PATTERN = /^[A-Za-z0-9-]+$/;

const LegalNameSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(LEGAL_NAME_MAX_LENGTH));
const LicenceNumberSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(LICENCE_NUMBER_MAX_LENGTH));
const BranchNameSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(BRANCH_NAME_MAX_LENGTH));
const VatNumberSchema = z
  .string()
  .check(
    z.trim(),
    z.minLength(1),
    z.maxLength(VAT_NUMBER_MAX_LENGTH),
    z.regex(VAT_NUMBER_PATTERN, 'Expected letters, digits and hyphens'),
  );
const PaymentInstructionsSchema = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(PAYMENT_INSTRUCTIONS_MAX_LENGTH));
const AddressSchema = z.string().check(z.trim(), z.minLength(1), z.maxLength(ADDRESS_MAX_LENGTH));

export const OrganisationSettingsSchema = z.object({
  id: z.string(),
  /** The trading name, set when the organisation was created. */
  name: z.string(),
  /** As registered. Null until the owner sets it. */
  legalName: z.nullable(z.string()),
  /** The consultancy's licence from its regulator. Null until the owner sets it. */
  licenceNumber: z.nullable(z.string()),
  /** The VAT number (PAN) as registered. VAT is charged on invoices only when it is set. */
  vatNumber: z.nullable(z.string()),
  /** How students pay: shown to them in the portal. Plain text; never render it as markup. */
  paymentInstructions: z.nullable(z.string()),
});

/**
 * Legal name and licence number are required: a PUT replaces them. The VAT
 * number and payment instructions are optional so an older client that does
 * not send them leaves them as they are; `null` clears them.
 */
export const UpdateOrganisationBodySchema = z.strictObject({
  legalName: LegalNameSchema,
  licenceNumber: LicenceNumberSchema,
  vatNumber: z.optional(z.nullable(VatNumberSchema)),
  /** Optional like the VAT number: absent leaves it as it is, `null` clears it. */
  paymentInstructions: z.optional(z.nullable(PaymentInstructionsSchema)),
});

export const OrganisationChangeResultSchema = z.object({ organisationId: z.string() });

export const BRANCH_STATUSES = ['open', 'closed'] as const;

export const BranchSchema = z.object({
  id: z.string(),
  name: z.string(),
  address: z.nullable(z.string()),
  status: z.enum(BRANCH_STATUSES),
});

export const BranchParamsSchema = z.strictObject({ branchId: ObjectIdSchema });

export const CreateBranchBodySchema = z.strictObject({
  name: BranchNameSchema,
  address: z.optional(AddressSchema),
});

/** Send only what changes. `address: null` clears it. */
export const UpdateBranchBodySchema = z
  .strictObject({
    name: z.optional(BranchNameSchema),
    address: z.optional(z.nullable(AddressSchema)),
  })
  .check(z.refine((body) => Object.keys(body).length > 0, 'Send at least one field to change'));

export const BranchChangeResultSchema = z.object({ branchId: z.string() });

export type OrganisationSettings = z.infer<typeof OrganisationSettingsSchema>;
export type UpdateOrganisationBody = z.infer<typeof UpdateOrganisationBodySchema>;
export type Branch = z.infer<typeof BranchSchema>;
export type CreateBranchBody = z.infer<typeof CreateBranchBodySchema>;
export type UpdateBranchBody = z.infer<typeof UpdateBranchBodySchema>;
