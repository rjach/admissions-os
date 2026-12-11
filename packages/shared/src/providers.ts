import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { PageQuerySchema } from './pagination';
import { DateOnlySchema, DESTINATION_COUNTRIES, MemberRefSchema, ShortTextSchema } from './records';

/**
 * Providers: the institutions a consultancy applies to (`/providers`). The
 * provider gate (`docs/03-workflows.md`, step 5) is checked before an
 * application is created and again before it is recorded as submitted.
 *
 * Registration facts are never written in code. A person checks the official
 * register and records what it said, where and when. The country packs hold
 * no provider register yet (`docs/13-tools-hub.md`: register import is R2).
 */

/** How the consultancy reaches the provider: its own agreement, or through an aggregator. */
export const PROVIDER_CHANNELS = ['direct', 'aggregator'] as const;
export type ProviderChannel = (typeof PROVIDER_CHANNELS)[number];

/** What the official register said when a person last checked it. */
export const PROVIDER_REGISTRATION_STATUSES = ['registered', 'not_registered'] as const;
export type ProviderRegistrationStatus = (typeof PROVIDER_REGISTRATION_STATUSES)[number];

/**
 * A registration check older than this many days no longer opens the gate.
 * A product default, not a provider fact: it follows the 30-day review cycle
 * of destination packs (`docs/06-country-packs.md`, rule 3). Recorded in the
 * Release 1 plan's blocked table so the founder can change it.
 */
export const REGISTRATION_CHECK_MAX_AGE_DAYS = 30;

/**
 * Why an application to a provider cannot be created or submitted. The web
 * app words each code.
 */
export const PROVIDER_GATES = [
  'provider_archived',
  'registration_missing',
  'registration_not_registered',
  'registration_out_of_date',
  'agreement_missing',
  'agreement_not_in_force',
] as const;
export type ProviderGate = (typeof PROVIDER_GATES)[number];

const MS_PER_DAY = 86_400_000;
const URL_MAX_LENGTH = 500;
const CODE_MAX_LENGTH = 40;
const CODE_PATTERN = /^[A-Za-z0-9 -]+$/;

function daysBetween(earlier: string, later: string): number {
  return Math.round(
    (Date.parse(`${later}T00:00:00.000Z`) - Date.parse(`${earlier}T00:00:00.000Z`)) / MS_PER_DAY,
  );
}

export interface ProviderGateInput {
  archived: boolean;
  /** The current registration check, or null when none is recorded. */
  registration: { status: ProviderRegistrationStatus; checkedOn: string } | null;
  agreement: { startsOn: string | null; endsOn: string | null };
  /** `YYYY-MM-DD`, UTC. */
  today: string;
}

/**
 * The gates still closed for a provider (`docs/03-workflows.md`, step 5):
 * registered on a check no older than REGISTRATION_CHECK_MAX_AGE_DAYS, and an
 * agreement in force today.
 *
 * @returns The closed gates, empty when applications may proceed
 */
export function providerGates(input: ProviderGateInput): ProviderGate[] {
  const closed: ProviderGate[] = [];
  if (input.archived) closed.push('provider_archived');
  const { registration, agreement, today } = input;
  if (registration === null) {
    closed.push('registration_missing');
  } else if (registration.status !== 'registered') {
    closed.push('registration_not_registered');
  } else if (daysBetween(registration.checkedOn, today) > REGISTRATION_CHECK_MAX_AGE_DAYS) {
    closed.push('registration_out_of_date');
  }
  if (agreement.startsOn === null) {
    closed.push('agreement_missing');
  } else if (
    today < agreement.startsOn ||
    (agreement.endsOn !== null && today > agreement.endsOn)
  ) {
    closed.push('agreement_not_in_force');
  }
  return closed;
}

/** A web address a person opens themselves. https only. We never fetch it. */
export const HttpsUrlSchema = z
  .url({ protocol: /^https$/, error: 'Expected an https:// address' })
  .check(z.maxLength(URL_MAX_LENGTH));

/** A registration code as written on the official register. */
export const RegistrationCodeSchema = z
  .string()
  .check(
    z.trim(),
    z.toUpperCase(),
    z.minLength(1),
    z.maxLength(CODE_MAX_LENGTH),
    z.regex(CODE_PATTERN, 'Expected letters, digits, spaces and hyphens'),
  );

export const ProviderParamsSchema = z.strictObject({ providerId: ObjectIdSchema });

export const PROVIDER_LIST_STATUSES = ['active', 'archived'] as const;

export const ProviderListQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  /** Active providers unless `archived` is asked for. */
  status: z._default(z.enum(PROVIDER_LIST_STATUSES), 'active'),
  destinationCountry: z.optional(z.enum(DESTINATION_COUNTRIES)),
});

const agreementDatesInOrder = (body: {
  agreementStartsOn?: string | null | undefined;
  agreementEndsOn?: string | null | undefined;
}) =>
  typeof body.agreementStartsOn !== 'string' ||
  typeof body.agreementEndsOn !== 'string' ||
  body.agreementStartsOn <= body.agreementEndsOn;

export const CreateProviderBodySchema = z
  .strictObject({
    name: ShortTextSchema,
    destinationCountry: z.enum(DESTINATION_COUNTRIES),
    channel: z.enum(PROVIDER_CHANNELS),
    /** Required when the channel is `aggregator`. */
    aggregatorName: z.optional(ShortTextSchema),
    portalUrl: z.optional(HttpsUrlSchema),
    /** Free text, for example the provider's note on its visa allocation. Can name people. */
    allocationNote: z.optional(ShortTextSchema),
    englishMinimum: z.optional(ShortTextSchema),
    englishMinimumSourceUrl: z.optional(HttpsUrlSchema),
    englishMinimumCheckedOn: z.optional(DateOnlySchema),
    /** The agreement under which the consultancy recruits for this provider. */
    agreementStartsOn: z.optional(DateOnlySchema),
    /** Omitted: open-ended. */
    agreementEndsOn: z.optional(DateOnlySchema),
  })
  .check(
    z.refine(
      (body) => body.channel !== 'aggregator' || body.aggregatorName !== undefined,
      'Name the aggregator',
    ),
    z.refine(agreementDatesInOrder, 'The agreement must end on or after its start'),
    z.refine(
      (body) => body.agreementEndsOn === undefined || body.agreementStartsOn !== undefined,
      'Record when the agreement starts',
    ),
  );

/**
 * Send only what changes. `null` clears an optional field. `archived: true`
 * stops new applications; existing ones are untouched.
 */
export const UpdateProviderBodySchema = z
  .strictObject({
    name: z.optional(ShortTextSchema),
    channel: z.optional(z.enum(PROVIDER_CHANNELS)),
    aggregatorName: z.optional(z.nullable(ShortTextSchema)),
    portalUrl: z.optional(z.nullable(HttpsUrlSchema)),
    allocationNote: z.optional(z.nullable(ShortTextSchema)),
    englishMinimum: z.optional(z.nullable(ShortTextSchema)),
    englishMinimumSourceUrl: z.optional(z.nullable(HttpsUrlSchema)),
    englishMinimumCheckedOn: z.optional(z.nullable(DateOnlySchema)),
    agreementStartsOn: z.optional(z.nullable(DateOnlySchema)),
    agreementEndsOn: z.optional(z.nullable(DateOnlySchema)),
    archived: z.optional(z.boolean()),
  })
  .check(
    z.refine((body) => Object.keys(body).length > 0, 'Send at least one field to change'),
    z.refine(agreementDatesInOrder, 'The agreement must end on or after its start'),
  );

/**
 * What a person read on the official register, where and when. `registered`
 * needs the code as the register shows it.
 */
export const RecordRegistrationCheckBodySchema = z
  .strictObject({
    status: z.enum(PROVIDER_REGISTRATION_STATUSES),
    registrationCode: z.optional(RegistrationCodeSchema),
    /** The register page the person read. */
    sourceUrl: HttpsUrlSchema,
    /** When they read it. Not in the future. */
    checkedOn: DateOnlySchema,
    note: z.optional(ShortTextSchema),
  })
  .check(
    z.refine(
      (body) => body.status !== 'registered' || body.registrationCode !== undefined,
      'Record the registration code as the register shows it',
    ),
  );

export const RegistrationCheckListQuerySchema = PageQuerySchema;

export const RegistrationCheckSchema = z.object({
  id: z.string(),
  status: z.enum(PROVIDER_REGISTRATION_STATUSES),
  registrationCode: z.nullable(z.string()),
  sourceUrl: z.string(),
  checkedOn: z.string(),
  note: z.nullable(z.string()),
  recordedBy: z.nullable(MemberRefSchema),
  recordedAt: z.string(),
});

/** The provider's current registration, from the check with the latest `checkedOn`. */
const RegistrationSummarySchema = z.object({
  checkId: z.string(),
  status: z.enum(PROVIDER_REGISTRATION_STATUSES),
  registrationCode: z.nullable(z.string()),
  checkedOn: z.string(),
});

export const ProviderListItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  destinationCountry: z.enum(DESTINATION_COUNTRIES),
  channel: z.enum(PROVIDER_CHANNELS),
  aggregatorName: z.nullable(z.string()),
  englishMinimum: z.optional(z.nullable(z.string())),
  englishMinimumSourceUrl: z.optional(z.nullable(z.string())),
  englishMinimumCheckedOn: z.optional(z.nullable(z.string())),
  registration: z.nullable(RegistrationSummarySchema),
  agreementStartsOn: z.nullable(z.string()),
  agreementEndsOn: z.nullable(z.string()),
  archived: z.boolean(),
  /** Gates closed today. Empty: applications may be created and submitted. */
  gates: z.array(z.enum(PROVIDER_GATES)),
  updatedAt: z.string(),
});

export const ProviderSchema = z.object({
  ...ProviderListItemSchema.shape,
  portalUrl: z.nullable(z.string()),
  allocationNote: z.nullable(z.string()),
  /** The check behind `registration`, with its source and who recorded it. */
  currentCheck: z.nullable(RegistrationCheckSchema),
  createdAt: z.string(),
});

export const ProviderChangeResultSchema = z.object({ providerId: z.string() });

export const RegistrationCheckResultSchema = z.object({
  providerId: z.string(),
  checkId: z.string(),
  /** False when an earlier `checkedOn` was recorded: it is kept as history only. */
  isCurrent: z.boolean(),
});

export type ProviderListQuery = z.infer<typeof ProviderListQuerySchema>;
export type CreateProviderBody = z.infer<typeof CreateProviderBodySchema>;
export type UpdateProviderBody = z.infer<typeof UpdateProviderBodySchema>;
export type RecordRegistrationCheckBody = z.infer<typeof RecordRegistrationCheckBodySchema>;
export type RegistrationCheck = z.infer<typeof RegistrationCheckSchema>;
export type ProviderListItem = z.infer<typeof ProviderListItemSchema>;
export type Provider = z.infer<typeof ProviderSchema>;
