import { z } from 'zod';

export const ROLES = [
  { value: 'owner', label: 'Owner or director' },
  { value: 'manager', label: 'Branch manager' },
  { value: 'staff', label: 'Counsellor or documentation officer' },
  { value: 'network', label: 'Agent network or master agent' },
  { value: 'other', label: 'Something else' },
] as const;

export const OFFICE_COUNTS = [
  { value: '1', label: 'One office' },
  { value: '2-5', label: '2 to 5' },
  { value: '6+', label: '6 or more' },
] as const;

export const MEETING_KINDS = [
  { value: 'kathmandu', label: 'At our office in Kathmandu' },
  { value: 'online', label: 'Online' },
] as const;

type Values<T extends readonly { value: string }[]> = T[number]['value'];
const valuesOf = <T extends readonly { value: string }[]>(options: T) =>
  options.map((option) => option.value) as [Values<T>, ...Values<T>[]];

const NAME_MAX = 120;
const ORGANISATION_MAX = 160;
const PHONE_MAX = 32;
const MESSAGE_MAX = 2000;

const NAME_MISSING = 'Enter your name.';
const EMAIL_INVALID = 'Enter an email address we can reply to.';
const ORGANISATION_MISSING = 'Enter the name of your consultancy or company.';

/** Single-line fields lose control characters, so nothing can break the email's layout. */
const singleLine = (max: number, missing: string) =>
  z
    .string(missing)
    .trim()
    .max(max)
    .transform((value) => value.replace(/[\p{Cc}\p{Cf}]+/gu, ' '));

/**
 * What a demo request may contain. `website` is the honeypot: a field people never see.
 * Unknown fields are refused.
 */
export const demoRequestSchema = z.strictObject({
  name: singleLine(NAME_MAX, NAME_MISSING).pipe(z.string().min(1, NAME_MISSING)),
  email: z.string(EMAIL_INVALID).trim().max(254).pipe(z.email(EMAIL_INVALID)),
  organisation: singleLine(ORGANISATION_MAX, ORGANISATION_MISSING).pipe(
    z.string().min(1, ORGANISATION_MISSING),
  ),
  phone: singleLine(PHONE_MAX, 'Enter a phone number, or leave it blank.').optional(),
  role: z.enum(valuesOf(ROLES), 'Choose your role.'),
  offices: z.enum(valuesOf(OFFICE_COUNTS), 'Choose how many offices you have.'),
  meeting: z.enum(valuesOf(MEETING_KINDS), 'Choose where to meet.'),
  message: z
    .string()
    .trim()
    .max(MESSAGE_MAX, 'Keep the message under 2,000 characters.')
    .optional(),
  website: z.string().optional(),
});

export type DemoRequest = z.infer<typeof demoRequestSchema>;

export type DemoRequestParse =
  | { kind: 'valid'; request: DemoRequest }
  | { kind: 'honeypot' }
  | { kind: 'invalid'; fieldErrors: Partial<Record<keyof DemoRequest, string>> };

function isDemoField(name: string): name is keyof DemoRequest {
  return Object.hasOwn(demoRequestSchema.shape, name);
}

/**
 * Turns submitted form fields into a demo request.
 * Field errors name the field and say what to fix; they never repeat what was typed.
 *
 * @param fields - the form's text fields
 * @returns the request, a honeypot hit, or the errors per field
 */
export function parseDemoRequest(fields: Record<string, string>): DemoRequestParse {
  const withoutEmpty = Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value.trim() !== ''),
  );
  if (withoutEmpty.website !== undefined) return { kind: 'honeypot' };

  const result = demoRequestSchema.safeParse(withoutEmpty);
  if (result.success) return { kind: 'valid', request: result.data };

  const fieldErrors: Partial<Record<keyof DemoRequest, string>> = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    const key = typeof field === 'string' && isDemoField(field) ? field : 'message';
    fieldErrors[key] ??=
      issue.code === 'unrecognized_keys' ? 'This form has an unexpected field.' : issue.message;
  }
  return { kind: 'invalid', fieldErrors };
}

const labelOf = (options: readonly { value: string; label: string }[], value: string) =>
  options.find((option) => option.value === value)?.label ?? value;

/**
 * The email our team receives. Plain text only, so nothing typed can become markup.
 *
 * @returns the subject and body
 */
export function demoRequestEmail(request: DemoRequest): { subject: string; text: string } {
  const lines = [
    'A demo request from the website.',
    '',
    `Name: ${request.name}`,
    `Email: ${request.email}`,
    `Organisation: ${request.organisation}`,
    `Phone: ${request.phone ?? 'not given'}`,
    `Role: ${labelOf(ROLES, request.role)}`,
    `Offices: ${labelOf(OFFICE_COUNTS, request.offices)}`,
    `Meeting: ${labelOf(MEETING_KINDS, request.meeting)}`,
    '',
    'Message:',
    request.message ?? '(none)',
    '',
    'The website does not store this request. This email is the only copy.',
  ];
  return { subject: 'Demo request from the website', text: lines.join('\n') };
}
