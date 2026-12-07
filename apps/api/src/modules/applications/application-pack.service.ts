import {
  APPLICATION_PACK_FIELDS,
  APPLICATION_PACK_SENSITIVE_FIELDS,
  type ApplicationPack,
  type ApplicationPackField,
} from '@aos/shared';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { gatesOf, isoDay, PROVIDER_GATE_FIELDS } from '../providers';
import { loadVisibleApplication } from './application-scope';

/**
 * The application pack (`/applications/[id]/pack`; `docs/03-workflows.md`,
 * step 5): the consultancy's own approved records for one application, laid
 * out to be copied into the provider's portal by a person in their own
 * session. We never log in to a portal, never hold a portal password and
 * never submit (`docs/00-vision-and-scope.md`, never-build list).
 *
 * Sensitive fields are not in the pack. A person reads each in clear through
 * the audited student reveal route, then copies it.
 */

/** A checklist is a few dozen items; this bounds the read all the same. */
const MAX_PACK_ITEMS = 200;
const FILE_NAME_INDEX_WIDTH = 2;
const NOT_REVOKED = { OR: [{ revokedAt: { isSet: false } }, { revokedAt: null }] };

/**
 * A file name with no personal data in it (personal-data.md: never in file
 * names): its place in the pack and the pack document type.
 *
 * @example packFileName(0, 'np.passport', 'pdf') === '01-np-passport.pdf'
 */
export function packFileName(index: number, documentType: string, format: string | null): string {
  const position = String(index + 1).padStart(FILE_NAME_INDEX_WIDTH, '0');
  const type = documentType.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  return format ? `${position}-${type}.${format.toLowerCase()}` : `${position}-${type}`;
}

function isSensitive(
  key: ApplicationPackField,
): key is keyof typeof APPLICATION_PACK_SENSITIVE_FIELDS {
  return key in APPLICATION_PACK_SENSITIVE_FIELDS;
}

interface PackSources {
  student: {
    fullName: string;
    email: string | null;
    phone: string;
    dateOfBirthSealed: string | null;
    passportNumberSealed: string | null;
  };
  application: {
    courseName: string;
    courseCode: string | null;
    intake: string;
    externalReference: string | null;
  };
  registrationCode: string | null;
}

function plainValue(key: ApplicationPackField, sources: PackSources): string | null {
  const { student, application } = sources;
  switch (key) {
    case 'student.full_name':
      return student.fullName;
    case 'student.email':
      return student.email;
    case 'student.phone':
      return student.phone;
    case 'course.name':
      return application.courseName;
    case 'course.code':
      return application.courseCode;
    case 'course.intake':
      return application.intake;
    case 'provider.registration_code':
      return sources.registrationCode;
    case 'application.external_reference':
      return application.externalReference;
    case 'student.date_of_birth':
    case 'student.passport_number':
      return null;
  }
}

function packFields(sources: PackSources): ApplicationPack['fields'] {
  return APPLICATION_PACK_FIELDS.map((key) => {
    if (isSensitive(key)) {
      const sealed =
        APPLICATION_PACK_SENSITIVE_FIELDS[key] === 'dateOfBirth'
          ? sources.student.dateOfBirthSealed
          : sources.student.passportNumberSealed;
      return { key, value: null, sensitive: true, isSet: sealed !== null };
    }
    const value = plainValue(key, sources);
    return { key, value, sensitive: false, isSet: value !== null };
  });
}

async function packDocuments(
  db: TenantTransaction,
  studentId: string,
): Promise<Pick<ApplicationPack, 'documents' | 'outstanding'>> {
  const items = await db.checklistItem.findMany({
    where: { studentId, inCurrentChecklist: true },
    orderBy: { documentType: 'asc' },
    take: MAX_PACK_ITEMS,
    select: { id: true, documentType: true, nameEn: true, status: true, currentDocumentId: true },
  });
  const approved = items.filter((item) => item.status === 'approved' && item.currentDocumentId);
  const documentIds = approved.flatMap((item) =>
    item.currentDocumentId ? [item.currentDocumentId] : [],
  );
  const files =
    documentIds.length === 0
      ? []
      : await db.document.findMany({
          where: { id: { in: documentIds }, studentId, purpose: 'checklist', status: 'current' },
          select: { id: true, format: true, pages: true, bytes: true },
        });
  const fileById = new Map(files.map((file) => [file.id, file]));
  const documents: ApplicationPack['documents'] = [];
  for (const item of approved) {
    const file = item.currentDocumentId ? fileById.get(item.currentDocumentId) : undefined;
    if (!file) continue;
    documents.push({
      documentId: file.id,
      checklistItemId: item.id,
      documentType: item.documentType,
      nameEn: item.nameEn,
      fileName: packFileName(documents.length, item.documentType, file.format),
      format: file.format,
      pages: file.pages,
      bytes: file.bytes,
    });
  }
  const outstanding = items
    .filter((item) => item.status !== 'approved' && item.status !== 'not_applicable')
    .map((item) => ({
      checklistItemId: item.id,
      documentType: item.documentType,
      nameEn: item.nameEn,
      status: item.status,
    }));
  return { documents, outstanding };
}

/**
 * The application pack for one application.
 *
 * @throws AppError not_found outside scope or in another organisation
 */
export async function readApplicationPack(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  request: { applicationId: string; now: Date },
): Promise<ApplicationPack> {
  const visible = await loadVisibleApplication(db, actor, actorMemberId, request.applicationId);
  const application = await db.application.findUniqueOrThrow({
    where: { id: visible.id },
    select: { courseName: true, courseCode: true, intake: true, externalReference: true },
  });
  const student = await db.student.findUniqueOrThrow({
    where: { id: visible.studentId },
    select: {
      fullName: true,
      email: true,
      phone: true,
      dateOfBirthSealed: true,
      passportNumberSealed: true,
    },
  });
  const provider = await db.provider.findUniqueOrThrow({
    where: { id: visible.providerId },
    select: { ...PROVIDER_GATE_FIELDS, portalUrl: true, registrationCode: true },
  });
  const approvals = await db.fileApproval.count({
    where: { AND: [{ studentId: visible.studentId }, NOT_REVOKED] },
  });
  return {
    applicationId: visible.id,
    studentId: visible.studentId,
    provider: { id: provider.id, name: provider.name, portalUrl: provider.portalUrl },
    providerGates: gatesOf(provider, isoDay(request.now)),
    fileApproved: approvals > 0,
    fields: packFields({ student, application, registrationCode: provider.registrationCode }),
    ...(await packDocuments(db, visible.studentId)),
  };
}
