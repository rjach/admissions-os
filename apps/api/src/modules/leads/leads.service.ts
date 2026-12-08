import {
  can,
  canMoveStage,
  CONVERTIBLE_LEAD_STAGES,
  LEAD_STAGE_MACHINE,
  LEAD_STAGES,
  nextStages,
  type CreateLeadBody,
  type Lead,
  type LeadBoard,
  type LeadListItem,
  type LeadListQuery,
  type LeadSearchBody,
  type LeadStage,
  type Note,
  type PageQuery,
  type RecordLeadContactBody,
  type UpdateLeadBody,
} from '@aos/shared';
import { SYSTEM_ACTOR_ID } from '../../platform/audit/audit';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import type { FieldKey } from '../../platform/field-encryption';
import { AppError, notFound } from '../../platform/errors';
import {
  COUNSELLOR_ROLES,
  loadActiveMember,
  loadMemberNames,
  memberRef,
  type MemberNames,
} from '../members';
import { assertUsableBranch } from '../organisation';
import {
  asDestination,
  assertIdCursor,
  contactSearchConditions,
  createStudent,
  NOTE_FIELDS,
  phoneKey,
  toNote,
} from '../students';

/** A filter on leads, as the tenant client takes it. */
export type LeadWhere = NonNullable<
  NonNullable<Parameters<TenantTransaction['lead']['findMany']>[0]>['where']
>;

const NO_LEADS: LeadWhere = { id: { in: [] } };
/** Rows per board column. The full column is the list filtered by stage. */
export const BOARD_COLUMN_LIMIT = 20;
const PRISMA_UNIQUE_VIOLATION = 'P2002';
const MANAGER_ROLES = ['owner', 'branch_manager'] as const;
const DUPLICATE_PHONE = 'Another lead already has this phone number';

/**
 * Which leads a person may see (`docs/02-product-map.md`, Roles): the owner
 * all; branch managers and front desk their branches; counsellors their own.
 *
 * @returns A filter to combine with every lead query
 */
export function leadScope(actor: Actor, actorMemberId: string): LeadWhere {
  switch (actor.role) {
    case 'owner':
      return {};
    case 'branch_manager':
    case 'front_desk':
      return { branchId: { in: [...actor.branchIds] } };
    case 'counsellor':
      return { ownerMemberId: actorMemberId };
    case 'documentation_officer':
    case 'finance':
      return NO_LEADS;
  }
}

const LEAD_CORE_FIELDS = {
  id: true,
  stage: true,
  branchId: true,
  ownerMemberId: true,
  firstContactAt: true,
} as const;

interface LeadCore {
  id: string;
  stage: LeadStage;
  branchId: string;
  ownerMemberId: string | null;
  firstContactAt: Date | null;
}

/**
 * Loads a lead the person may see. Outside their scope it is "not found".
 *
 * @throws AppError not_found
 */
export async function loadVisibleLead(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  leadId: string,
): Promise<LeadCore> {
  const lead = await db.lead.findFirst({
    where: { AND: [{ id: leadId }, leadScope(actor, actorMemberId)] },
    select: LEAD_CORE_FIELDS,
  });
  if (!lead) throw notFound('Lead', { leadId });
  return lead;
}

export const LEAD_LIST_FIELDS = {
  id: true,
  fullName: true,
  phone: true,
  stage: true,
  source: true,
  branchId: true,
  ownerMemberId: true,
  lastContactAt: true,
  nextAction: true,
  nextActionDueAt: true,
  createdAt: true,
} as const;

interface LeadListRow {
  id: string;
  fullName: string;
  phone: string;
  stage: LeadStage;
  source: LeadListItem['source'];
  branchId: string;
  ownerMemberId: string | null;
  lastContactAt: Date | null;
  nextAction: string | null;
  nextActionDueAt: Date | null;
  createdAt: Date;
}

/** The list form of a lead, with the owner's name. */
export function toLeadListItem(row: LeadListRow, names: MemberNames): LeadListItem {
  return {
    id: row.id,
    fullName: row.fullName,
    phone: row.phone,
    stage: row.stage,
    source: row.source,
    branchId: row.branchId,
    owner: memberRef(names, row.ownerMemberId),
    lastContactAt: row.lastContactAt?.toISOString() ?? null,
    nextAction: row.nextAction,
    nextActionDueAt: row.nextActionDueAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function filterWhere(filters: {
  stage?: LeadStage | undefined;
  source?: LeadListItem['source'] | undefined;
  branchId?: string | undefined;
  ownerMemberId?: string | undefined;
}): LeadWhere {
  return {
    ...(filters.stage === undefined ? {} : { stage: filters.stage }),
    ...(filters.source === undefined ? {} : { source: filters.source }),
    ...(filters.branchId === undefined ? {} : { branchId: filters.branchId }),
    ...(filters.ownerMemberId === undefined ? {} : { ownerMemberId: filters.ownerMemberId }),
  };
}

interface LeadPage {
  items: LeadListItem[];
  nextCursor: string | null;
}

async function pageOfLeads(
  db: TenantTransaction,
  where: LeadWhere[],
  page: { cursor?: string | undefined; limit: number },
): Promise<LeadPage> {
  const rows = await db.lead.findMany({
    where: { AND: [...where, page.cursor ? { id: { lt: page.cursor } } : {}] },
    orderBy: { id: 'desc' },
    take: page.limit + 1,
    select: LEAD_LIST_FIELDS,
  });
  const pageRows = rows.slice(0, page.limit);
  const names = await loadMemberNames(
    db,
    pageRows.map((row) => row.ownerMemberId),
  );
  return {
    items: pageRows.map((row) => toLeadListItem(row, names)),
    nextCursor: rows.length > page.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

/**
 * One page of the leads a person may see, newest first.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function listLeads(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  query: LeadListQuery,
): Promise<LeadPage> {
  assertIdCursor(query.cursor);
  return pageOfLeads(db, [leadScope(actor, actorMemberId), filterWhere(query)], query);
}

/**
 * Like listLeads, matching the text against name, email and phone. The same
 * scope: a person finds only leads they could list.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function searchLeads(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  body: LeadSearchBody,
): Promise<LeadPage> {
  assertIdCursor(body.cursor, 'body.cursor');
  return pageOfLeads(
    db,
    [
      leadScope(actor, actorMemberId),
      filterWhere(body),
      { OR: contactSearchConditions(body.text) },
    ],
    body,
  );
}

/**
 * The lead board: per stage, how many leads the person may see and the newest
 * BOARD_COLUMN_LIMIT of them.
 */
export async function leadBoard(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  filters: { branchId?: string | undefined; ownerMemberId?: string | undefined },
): Promise<LeadBoard> {
  const where: LeadWhere = { AND: [leadScope(actor, actorMemberId), filterWhere(filters)] };
  const countByStage = new Map<LeadStage, number>();
  const rowsByStage = new Map<LeadStage, LeadListRow[]>();
  // Two queries per stage: the stage list is a fixed five, and MongoDB through
  // Prisma has no "first N of each group" in one query.
  for (const stage of LEAD_STAGES) {
    countByStage.set(stage, await db.lead.count({ where: { AND: [where, { stage }] } }));
    const rows = await db.lead.findMany({
      where: { AND: [where, { stage }] },
      orderBy: { id: 'desc' },
      take: BOARD_COLUMN_LIMIT,
      select: LEAD_LIST_FIELDS,
    });
    rowsByStage.set(stage, rows);
  }
  const names = await loadMemberNames(
    db,
    [...rowsByStage.values()].flat().map((row) => row.ownerMemberId),
  );
  return {
    columns: LEAD_STAGES.map((stage) => ({
      stage,
      count: countByStage.get(stage) ?? 0,
      items: (rowsByStage.get(stage) ?? []).map((row) => toLeadListItem(row, names)),
    })),
  };
}

/**
 * One lead, with the stages the person may move it to.
 *
 * @throws AppError not_found outside scope
 */
export async function readLead(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  leadId: string,
): Promise<Lead> {
  const visible = await loadVisibleLead(db, actor, actorMemberId, leadId);
  const row = await db.lead.findUniqueOrThrow({
    where: { id: visible.id },
    select: {
      ...LEAD_LIST_FIELDS,
      email: true,
      campaign: true,
      destinationCountry: true,
      preferredIntake: true,
      levelSought: true,
      firstContactAt: true,
      studentId: true,
      updatedAt: true,
    },
  });
  const names = await loadMemberNames(db, [row.ownerMemberId]);
  return {
    ...toLeadListItem(row, names),
    email: row.email,
    campaign: row.campaign,
    destinationCountry: asDestination(row.destinationCountry),
    preferredIntake: row.preferredIntake,
    levelSought: row.levelSought,
    firstContactAt: row.firstContactAt?.toISOString() ?? null,
    studentId: row.studentId,
    updatedAt: row.updatedAt.toISOString(),
    nextStages: nextStages(LEAD_STAGE_MACHINE, row.stage, actor.role),
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === PRISMA_UNIQUE_VIOLATION
  );
}

async function resolveOwner(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  requested: string | undefined,
): Promise<string | null> {
  if (requested === undefined) return actor.role === 'counsellor' ? actorMemberId : null;
  if (requested !== actorMemberId && !can(actor.role, 'lead.assign')) {
    throw new AppError('forbidden', 'Only a manager can give a lead to someone else');
  }
  const owner = await loadActiveMember(db, requested, COUNSELLOR_ROLES);
  return owner.id;
}

/**
 * Records a walk-in or phone enquiry. One phone number is one lead in an
 * organisation: when the number is already known, nothing is created and the
 * existing lead is returned (duplicates merge, never fork).
 *
 * @returns The lead, whether it was created, and whether the caller may open it
 * @throws AppError not_found for a branch the person cannot use; forbidden when a
 *   non-manager gives the lead to someone else
 */
export async function createLead(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  body: CreateLeadBody,
): Promise<{ leadId: string; created: boolean; visible: boolean }> {
  const key = phoneKey(body.phone);
  const existing = await db.lead.findFirst({ where: { phoneKey: key }, select: { id: true } });
  if (existing) {
    const visible = await db.lead.count({
      where: { AND: [{ id: existing.id }, leadScope(actor, actorMemberId)] },
    });
    return { leadId: existing.id, created: false, visible: visible > 0 };
  }
  await assertUsableBranch(db, actor, body.branchId);
  const ownerMemberId = await resolveOwner(db, actor, actorMemberId, body.ownerMemberId);
  try {
    const lead = await db.lead.create({
      data: {
        orgId: actor.orgId,
        branchId: body.branchId,
        fullName: body.fullName,
        phone: body.phone,
        phoneKey: key,
        email: body.email ?? null,
        source: body.source,
        campaign: body.campaign ?? null,
        stage: 'new',
        ownerMemberId,
        destinationCountry: body.destinationCountry ?? null,
        preferredIntake: body.preferredIntake ?? null,
        levelSought: body.levelSought ?? null,
        firstContactAt: null,
        lastContactAt: null,
        lastContactChannel: null,
        nextAction: null,
        nextActionDueAt: null,
        studentId: null,
        createdByMemberId: actorMemberId,
      },
      select: { id: true },
    });
    return { leadId: lead.id, created: true, visible: true };
  } catch (error) {
    // Two enquiries from one number at once: the unique index keeps one lead.
    if (isUniqueViolation(error)) throw new AppError('conflict', DUPLICATE_PHONE);
    throw error;
  }
}

/** A WhatsApp lead's name when the contact set no profile name. Fixed text, not personal data. */
export const WHATSAPP_LEAD_FALLBACK_NAME = 'WhatsApp enquiry';

/** A WhatsApp sender, as the inbound job knows them. */
export interface WhatsAppContact {
  /** `+` and the WhatsApp ID. */
  phone: string;
  /** The name the contact set in WhatsApp, if any. */
  profileName: string | null;
}

/** The lead a sender's number belongs to. */
export interface MatchedLead {
  leadId: string;
  /** Set when the lead was converted: the conversation belongs with the student too. */
  studentId: string | null;
  created: boolean;
}

/**
 * Finds the lead for each WhatsApp sender by phone number, and creates one for
 * a number no lead has (workflow 1: duplicates merge, never fork). A new lead
 * is in the connected number's office, source `whatsapp`, stage `new`, with no
 * owner (routing is Release 2), named as the contact named themselves in
 * WhatsApp, and created by the system. First and last contact stay empty: they
 * record a colleague's contact, not the enquiry.
 *
 * Two jobs creating the same number at once: the unique phone key index keeps
 * one lead, and the other job's transaction fails and is retried.
 *
 * @param db - The tenant client in the job's transaction
 * @param orgId - The job's organisation
 * @param branchId - The connected number's office
 * @param contacts - The senders; a bounded list from one delivery
 * @returns The lead for each sender, by phone key
 */
export async function matchOrCreateWhatsAppLeads(
  db: TenantTransaction,
  orgId: string,
  branchId: string,
  contacts: readonly WhatsAppContact[],
): Promise<Map<string, MatchedLead>> {
  const byKey = new Map(contacts.map((contact) => [phoneKey(contact.phone), contact]));
  const keys = [...byKey.keys()];
  const matched = new Map<string, MatchedLead>();
  if (keys.length === 0) return matched;
  const existing = await db.lead.findMany({
    where: { phoneKey: { in: keys } },
    select: { id: true, phoneKey: true, studentId: true },
  });
  for (const lead of existing) {
    matched.set(lead.phoneKey, { leadId: lead.id, studentId: lead.studentId, created: false });
  }
  const missing = keys.filter((key) => !matched.has(key));
  if (missing.length === 0) return matched;
  await db.lead.createMany({
    data: missing.map((key) => {
      const contact = byKey.get(key);
      return {
        orgId,
        branchId,
        fullName: contact?.profileName ?? WHATSAPP_LEAD_FALLBACK_NAME,
        phone: contact?.phone ?? key,
        phoneKey: key,
        email: null,
        source: 'whatsapp' as const,
        campaign: null,
        stage: 'new' as const,
        ownerMemberId: null,
        destinationCountry: null,
        preferredIntake: null,
        levelSought: null,
        firstContactAt: null,
        lastContactAt: null,
        lastContactChannel: null,
        nextAction: null,
        nextActionDueAt: null,
        studentId: null,
        // Nobody on staff made it: the contact's message did.
        createdByMemberId: SYSTEM_ACTOR_ID,
      };
    }),
  });
  const created = await db.lead.findMany({
    where: { phoneKey: { in: missing } },
    select: { id: true, phoneKey: true },
  });
  for (const lead of created) {
    matched.set(lead.phoneKey, { leadId: lead.id, studentId: null, created: true });
  }
  return matched;
}

async function assertPhoneFree(db: TenantTransaction, key: string, leadId: string): Promise<void> {
  const clash = await db.lead.findFirst({
    where: { phoneKey: key, id: { not: leadId } },
    select: { id: true },
  });
  if (clash) throw new AppError('conflict', DUPLICATE_PHONE, { logContext: { leadId } });
}

/**
 * Changes a lead's details or next action. Moving it to another branch is a manager's change.
 *
 * @throws AppError not_found outside scope; forbidden for a branch move by a
 *   non-manager; conflict for a phone number another lead has, or a converted lead
 */
export async function updateLead(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  change: { leadId: string; body: UpdateLeadBody },
): Promise<{ leadId: string }> {
  const lead = await loadVisibleLead(db, actor, actorMemberId, change.leadId);
  const { body } = change;
  if (lead.stage === 'converted') {
    throw new AppError('conflict', 'This lead is now a student. Change the student instead');
  }
  if (body.branchId !== undefined && body.branchId !== lead.branchId) {
    if (!MANAGER_ROLES.some((role) => role === actor.role)) {
      throw new AppError('forbidden', 'Only a manager can move a lead to another branch');
    }
    await assertUsableBranch(db, actor, body.branchId);
  }
  const key = body.phone === undefined ? undefined : phoneKey(body.phone);
  if (key !== undefined) await assertPhoneFree(db, key, lead.id);
  await db.lead.update({
    where: { id: lead.id },
    data: {
      fullName: body.fullName,
      phone: body.phone,
      phoneKey: key,
      email: body.email,
      campaign: body.campaign,
      branchId: body.branchId,
      destinationCountry: body.destinationCountry,
      preferredIntake: body.preferredIntake,
      levelSought: body.levelSought,
      nextAction: body.nextAction,
      nextActionDueAt: toDate(body.nextActionDueAt),
    },
    select: { id: true },
  });
  return { leadId: lead.id };
}

function toDate(value: string | null | undefined): Date | null | undefined {
  if (value === undefined || value === null) return value;
  return new Date(value);
}

/**
 * Moves a lead between stages through LEAD_STAGE_MACHINE. Conversion is not a
 * stage change: it has its own route.
 *
 * @throws AppError not_found outside scope; forbidden for a move the table does not
 *   allow; conflict when the lead changed stage meanwhile
 */
export async function changeLeadStage(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  change: { leadId: string; stage: LeadStage },
): Promise<{ leadId: string }> {
  const lead = await loadVisibleLead(db, actor, actorMemberId, change.leadId);
  if (!canMoveStage(LEAD_STAGE_MACHINE, lead.stage, change.stage, actor.role)) {
    throw new AppError('forbidden', 'This stage change is not allowed', {
      logContext: { leadId: lead.id, from: lead.stage, to: change.stage },
    });
  }
  const moved = await db.lead.updateMany({
    where: { id: lead.id, stage: lead.stage },
    data: { stage: change.stage },
  });
  if (moved.count !== 1) {
    throw new AppError('conflict', 'This lead’s stage changed meanwhile. Reload and try again');
  }
  return { leadId: lead.id };
}

/**
 * Gives a lead to a colleague, or leaves it unassigned.
 *
 * @throws AppError not_found outside scope or for an inactive member; invalid_input
 *   for a member who cannot own leads
 */
export async function assignLead(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  change: { leadId: string; ownerMemberId: string | null },
): Promise<{ leadId: string }> {
  const lead = await loadVisibleLead(db, actor, actorMemberId, change.leadId);
  if (change.ownerMemberId !== null) {
    await loadActiveMember(db, change.ownerMemberId, COUNSELLOR_ROLES);
  }
  await db.lead.update({
    where: { id: lead.id },
    data: { ownerMemberId: change.ownerMemberId },
    select: { id: true },
  });
  return { leadId: lead.id };
}

/**
 * Records a call, message or visit: the time and channel, the next action,
 * and the summary as a contact note. A new or lost lead becomes contacted,
 * when the stage table allows it for the person's role.
 *
 * @throws AppError not_found outside scope; conflict for a converted lead
 */
export async function recordLeadContact(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  contact: { leadId: string; body: RecordLeadContactBody; now: Date },
): Promise<{ leadId: string }> {
  const lead = await loadVisibleLead(db, actor, actorMemberId, contact.leadId);
  if (lead.stage === 'converted') {
    throw new AppError('conflict', 'This lead is now a student. Add a note to the student');
  }
  const { body, now } = contact;
  const becomesContacted =
    lead.stage !== 'contacted' &&
    canMoveStage(LEAD_STAGE_MACHINE, lead.stage, 'contacted', actor.role) &&
    (lead.stage === 'new' || lead.stage === 'lost');
  await db.lead.update({
    where: { id: lead.id },
    data: {
      lastContactAt: now,
      lastContactChannel: body.channel,
      firstContactAt: lead.firstContactAt ?? now,
      nextAction: body.nextAction,
      nextActionDueAt: toDate(body.nextActionDueAt),
      ...(becomesContacted ? { stage: 'contacted' as const } : {}),
    },
    select: { id: true },
  });
  if (body.summary !== undefined) {
    await db.note.create({
      data: {
        orgId: actor.orgId,
        studentId: null,
        leadId: lead.id,
        kind: 'contact',
        text: body.summary,
        authorMemberId: actorMemberId,
      },
      select: { id: true },
    });
  }
  return { leadId: lead.id };
}

async function resolveConvertedCounsellor(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  requested: string | undefined,
  leadOwner: string | null,
): Promise<string | null> {
  if (requested !== undefined) {
    if (requested !== actorMemberId && !can(actor.role, 'student.assign')) {
      throw new AppError('forbidden', 'Only a manager can assign a student to someone else');
    }
    return (await loadActiveMember(db, requested, COUNSELLOR_ROLES)).id;
  }
  if (leadOwner !== null) {
    // The lead's owner carries on as counsellor, if they still can.
    const owner = await db.membership.findFirst({
      where: { id: leadOwner, status: 'active', role: { in: [...COUNSELLOR_ROLES] } },
      select: { id: true },
    });
    if (owner) return owner.id;
  }
  return actor.role === 'counsellor' ? actorMemberId : null;
}

/**
 * Converts a lead into a student, in one transaction: the student is created
 * from the lead's details and the lead is marked converted and linked to it.
 * Notes on the lead appear on the student's timeline.
 *
 * @throws AppError not_found outside scope or for a branch the person cannot use;
 *   conflict when the lead is lost, already converted, or changed meanwhile
 */
export async function convertLead(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  fieldKey: FieldKey,
  request: { leadId: string; counsellorMemberId: string | undefined },
): Promise<{ leadId: string; studentId: string }> {
  const lead = await loadVisibleLead(db, actor, actorMemberId, request.leadId);
  if (!CONVERTIBLE_LEAD_STAGES.includes(lead.stage)) {
    throw new AppError('conflict', 'Only an open lead can be converted', {
      logContext: { leadId: lead.id, stage: lead.stage },
    });
  }
  const details = await db.lead.findUniqueOrThrow({
    where: { id: lead.id },
    select: {
      fullName: true,
      phone: true,
      email: true,
      destinationCountry: true,
      preferredIntake: true,
      levelSought: true,
    },
  });
  const counsellorMemberId = await resolveConvertedCounsellor(
    db,
    actor,
    actorMemberId,
    request.counsellorMemberId,
    lead.ownerMemberId,
  );
  const destination = asDestination(details.destinationCountry);
  const { studentId } = await createStudent(db, actor, actorMemberId, fieldKey, {
    fullName: details.fullName,
    phone: details.phone,
    email: details.email,
    branchId: lead.branchId,
    counsellorMemberId,
    ...(destination ? { destinationCountry: destination } : {}),
    ...(details.preferredIntake ? { intake: details.preferredIntake } : {}),
    ...(details.levelSought ? { levelSought: details.levelSought } : {}),
    leadId: lead.id,
  });
  const marked = await db.lead.updateMany({
    where: { id: lead.id, stage: { in: [...CONVERTIBLE_LEAD_STAGES] } },
    data: { stage: 'converted', studentId },
  });
  if (marked.count !== 1) {
    throw new AppError('conflict', 'This lead changed meanwhile. Reload and try again');
  }
  return { leadId: lead.id, studentId };
}

/**
 * One page of a lead's notes, newest first.
 *
 * @throws AppError not_found outside scope; invalid_input for a bad cursor
 */
export async function listLeadNotes(
  db: TenantTransaction,
  actor: Actor,
  actorMemberId: string,
  request: { leadId: string; page: PageQuery },
): Promise<{ items: Note[]; nextCursor: string | null }> {
  assertIdCursor(request.page.cursor);
  const lead = await loadVisibleLead(db, actor, actorMemberId, request.leadId);
  const { page } = request;
  const rows = await db.note.findMany({
    where: { leadId: lead.id, ...(page.cursor ? { id: { lt: page.cursor } } : {}) },
    orderBy: { id: 'desc' },
    take: page.limit + 1,
    select: NOTE_FIELDS,
  });
  const pageRows = rows.slice(0, page.limit);
  const names = await loadMemberNames(
    db,
    pageRows.map((row) => row.authorMemberId),
  );
  return {
    items: pageRows.map((row) => toNote(row, names)),
    nextCursor: rows.length > page.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}
