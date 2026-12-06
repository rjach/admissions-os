import * as z from 'zod/mini';
import { DocumentVersionSchema } from './documents';
import { ObjectIdSchema } from './ids';
import { PageQuerySchema } from './pagination';
import { MemberRefSchema } from './records';
import { PerStudentTextSchema } from './templates';

/**
 * The service agreement on `/students/[id]/agreement`: generated from an
 * agreement template version with the student's details, handed to the
 * student, and signed. A signed copy is uploaded through the document upload
 * path; the student portal will record an in-portal acceptance later. There
 * is no e-signature vendor.
 */

export const AGREEMENT_STATUSES = ['draft', 'sent', 'signed', 'void'] as const;
export type AgreementStatus = (typeof AGREEMENT_STATUSES)[number];

/**
 * Allowed moves. A newer agreement voids a draft or sent one; a signed one
 * is never changed. Signing is reached only through a clean signed-copy
 * upload (or, later, a portal acceptance).
 */
export const AGREEMENT_TRANSITIONS: Readonly<Record<AgreementStatus, readonly AgreementStatus[]>> =
  {
    draft: ['sent', 'signed', 'void'],
    sent: ['sent', 'signed', 'void'],
    signed: [],
    void: [],
  };

/** @returns true only when the table lists the move */
export function canMoveAgreement(from: AgreementStatus, to: AgreementStatus): boolean {
  return AGREEMENT_TRANSITIONS[from].includes(to);
}

/** How the agreement reached the student. Recorded by a person; we send nothing ourselves. */
export const AGREEMENT_SEND_CHANNELS = ['in_person', 'email', 'whatsapp', 'other'] as const;

export const SIGNATURE_METHODS = ['signed_copy_upload', 'portal_acceptance'] as const;

export const AgreementParamsSchema = z.strictObject({
  studentId: ObjectIdSchema,
  agreementId: ObjectIdSchema,
});

export const AgreementListQuerySchema = PageQuerySchema;

/** The per-student parts of the agreement. Only what the chosen template uses is needed. */
export const GenerateAgreementBodySchema = z.strictObject({
  templateId: ObjectIdSchema,
  services: z.optional(PerStudentTextSchema),
  fees: z.optional(PerStudentTextSchema),
  institutions: z.optional(PerStudentTextSchema),
});

export const RecordAgreementSentBodySchema = z.strictObject({
  channel: z.enum(AGREEMENT_SEND_CHANNELS),
});

export const AgreementListItemSchema = z.object({
  id: z.string(),
  status: z.enum(AGREEMENT_STATUSES),
  templateId: z.string(),
  templateVersion: z.number(),
  generatedAt: z.string(),
  generatedBy: z.nullable(MemberRefSchema),
  sentAt: z.nullable(z.string()),
  sentChannel: z.nullable(z.enum(AGREEMENT_SEND_CHANNELS)),
  signedAt: z.nullable(z.string()),
  signatureMethod: z.nullable(z.enum(SIGNATURE_METHODS)),
});

export const AgreementSchema = z.object({
  ...AgreementListItemSchema.shape,
  /** The agreement as generated. Plain text: never render it as markup. */
  renderedText: z.string(),
  /** SHA-256 of the text, so the copy signed can be matched to the copy generated. */
  renderedSha256: z.string(),
  signedDocument: z.nullable(DocumentVersionSchema),
});

export const AgreementChangeResultSchema = z.object({
  studentId: z.string(),
  agreementId: z.string(),
});

export type GenerateAgreementBody = z.infer<typeof GenerateAgreementBodySchema>;
export type AgreementListItem = z.infer<typeof AgreementListItemSchema>;
export type Agreement = z.infer<typeof AgreementSchema>;
