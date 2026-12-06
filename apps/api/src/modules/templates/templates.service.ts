import {
  scanPlaceholders,
  type CreateTemplateBody,
  type Template,
  type TemplateKind,
  type TemplateListItem,
  type TemplateListQuery,
  type TemplatePlaceholder,
  type TemplateVersion,
  type UpdateTemplateBody,
} from '@aos/shared';
import { findForbiddenWording } from '../ai';
import type { Actor } from '../../platform/context';
import type { TenantTransaction } from '../../platform/db/database';
import { AppError, notFound } from '../../platform/errors';
import { loadMemberNames, memberRef, type MemberNames } from '../members';
import { assertIdCursor } from '../students';
import { DEFAULT_TEMPLATES } from './default-templates';

/**
 * Templates per organisation (`/templates`). Each save is a new version;
 * nothing is overwritten, so an agreement always points at the exact text it
 * was generated from. Text that promises an outcome or judges a document or a
 * person is refused, in templates as in model output (`docs/09-compliance-and-legal.md`).
 */

export interface TemplateWork {
  db: TenantTransaction;
  actor: Actor;
  memberId: string;
}

const TEMPLATE_LIST_FIELDS = {
  id: true,
  kind: true,
  name: true,
  language: true,
  currentVersion: true,
  defaultKey: true,
  archivedAt: true,
  updatedAt: true,
} as const;

interface TemplateListRow {
  id: string;
  kind: TemplateKind;
  name: string;
  language: TemplateListItem['language'];
  currentVersion: number;
  defaultKey: string | null;
  archivedAt: Date | null;
  updatedAt: Date;
}

function toListItem(row: TemplateListRow): TemplateListItem {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    language: row.language,
    currentVersion: row.currentVersion,
    isDefault: row.defaultKey !== null,
    archived: row.archivedAt !== null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function notArchived() {
  return { OR: [{ archivedAt: { isSet: false } }, { archivedAt: null }] };
}

/**
 * Checks a template body before it is saved: placeholders that exist for its
 * kind, and no forbidden wording.
 *
 * @returns The placeholders it uses
 * @throws AppError invalid_input, never echoing the text
 */
export function validateTemplateBody(kind: TemplateKind, body: string): TemplatePlaceholder[] {
  const scan = scanPlaceholders(kind, body);
  if (!scan.ok) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [
        {
          path: 'body.body',
          message: 'Uses a placeholder that does not exist for this kind of template',
        },
      ],
    });
  }
  const hit = findForbiddenWording(body);
  if (hit) {
    throw new AppError('invalid_input', 'The request is not valid', {
      issues: [
        {
          path: 'body.body',
          message:
            'Contains wording we never send: a promised outcome, an outcome prediction, or a judgement on whether a document or person is genuine',
        },
      ],
      logContext: { wordingCategory: hit.category },
    });
  }
  return scan.placeholders;
}

/**
 * One page of templates, newest first, by kind. Archived ones only on request.
 *
 * @throws AppError invalid_input for a bad cursor
 */
export async function listTemplates(
  db: TenantTransaction,
  query: TemplateListQuery,
): Promise<{ items: TemplateListItem[]; nextCursor: string | null }> {
  assertIdCursor(query.cursor);
  const rows: TemplateListRow[] = await db.template.findMany({
    where: {
      AND: [
        query.kind === undefined ? {} : { kind: query.kind },
        query.includeArchived === 'true' ? {} : notArchived(),
        query.cursor ? { id: { lt: query.cursor } } : {},
      ],
    },
    orderBy: { id: 'desc' },
    take: query.limit + 1,
    select: TEMPLATE_LIST_FIELDS,
  });
  const pageRows = rows.slice(0, query.limit);
  return {
    items: pageRows.map(toListItem),
    nextCursor: rows.length > query.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

async function loadTemplate(db: TenantTransaction, templateId: string): Promise<TemplateListRow> {
  const template = await db.template.findUnique({
    where: { id: templateId },
    select: TEMPLATE_LIST_FIELDS,
  });
  if (!template) throw notFound('Template', { templateId });
  return template;
}

/**
 * A template with the text of its current version.
 *
 * @throws AppError not_found for a template of another organisation
 */
export async function readTemplate(db: TenantTransaction, templateId: string): Promise<Template> {
  const template = await loadTemplate(db, templateId);
  const version = await db.templateVersion.findFirst({
    where: { templateId: template.id, version: template.currentVersion },
    select: { body: true, placeholders: true, createdAt: true, createdByMemberId: true },
  });
  if (!version) throw notFound('Template', { templateId });
  const names = await loadMemberNames(db, [version.createdByMemberId]);
  return {
    ...toListItem(template),
    body: version.body,
    placeholders: version.placeholders,
    versionCreatedAt: version.createdAt.toISOString(),
    versionCreatedBy: memberRef(names, version.createdByMemberId),
  };
}

/**
 * Every saved version of a template, newest first. Texts are read one at a time.
 *
 * @throws AppError not_found for a template of another organisation; invalid_input for a bad cursor
 */
export async function listTemplateVersions(
  db: TenantTransaction,
  request: { templateId: string; page: { cursor?: string | undefined; limit: number } },
): Promise<{ items: TemplateVersion[]; nextCursor: string | null }> {
  const { page } = request;
  assertIdCursor(page.cursor);
  const template = await loadTemplate(db, request.templateId);
  const rows = await db.templateVersion.findMany({
    where: { templateId: template.id, ...(page.cursor ? { id: { lt: page.cursor } } : {}) },
    orderBy: { id: 'desc' },
    take: page.limit + 1,
    select: {
      id: true,
      version: true,
      placeholders: true,
      createdAt: true,
      createdByMemberId: true,
    },
  });
  const pageRows = rows.slice(0, page.limit);
  const names: MemberNames = await loadMemberNames(
    db,
    pageRows.map((row) => row.createdByMemberId),
  );
  return {
    items: pageRows.map((row) => ({
      version: row.version,
      placeholders: row.placeholders,
      createdAt: row.createdAt.toISOString(),
      createdBy: memberRef(names, row.createdByMemberId),
    })),
    nextCursor: rows.length > page.limit ? (pageRows.at(-1)?.id ?? null) : null,
  };
}

/**
 * Creates a template and its first version.
 *
 * @throws AppError invalid_input for an unknown placeholder or forbidden wording
 */
export async function createTemplate(
  work: TemplateWork,
  body: CreateTemplateBody,
  defaultKey: string | null = null,
): Promise<{ templateId: string; version: number }> {
  const placeholders = validateTemplateBody(body.kind, body.body);
  const template = await work.db.template.create({
    data: {
      orgId: work.actor.orgId,
      kind: body.kind,
      name: body.name,
      language: body.language,
      currentVersion: 1,
      defaultKey,
      createdByMemberId: work.memberId,
    },
    select: { id: true },
  });
  await work.db.templateVersion.create({
    data: {
      orgId: work.actor.orgId,
      templateId: template.id,
      version: 1,
      body: body.body,
      placeholders,
      createdByMemberId: work.memberId,
    },
    select: { id: true },
  });
  return { templateId: template.id, version: 1 };
}

/**
 * Saves a new version of a template's text. Earlier versions stay as they
 * were, so agreements generated from them still read the same.
 *
 * @throws AppError not_found; invalid_input for an unknown placeholder or forbidden wording;
 *   conflict when another save took the number first
 */
export async function addTemplateVersion(
  work: TemplateWork,
  request: { templateId: string; body: string },
): Promise<{ templateId: string; version: number }> {
  const template = await loadTemplate(work.db, request.templateId);
  const placeholders = validateTemplateBody(template.kind, request.body);
  const version = template.currentVersion + 1;
  const moved = await work.db.template.updateMany({
    where: { id: template.id, currentVersion: template.currentVersion },
    data: { currentVersion: version },
  });
  if (moved.count !== 1) {
    throw new AppError('conflict', 'This template changed meanwhile. Reload and try again', {
      logContext: { templateId: template.id },
    });
  }
  await work.db.templateVersion.create({
    data: {
      orgId: work.actor.orgId,
      templateId: template.id,
      version,
      body: request.body,
      placeholders,
      createdByMemberId: work.memberId,
    },
    select: { id: true },
  });
  return { templateId: template.id, version };
}

/**
 * Renames a template or archives it. An archived template is not offered for
 * new agreements; ones already generated keep their text.
 *
 * @throws AppError not_found
 */
export async function updateTemplate(
  work: TemplateWork,
  request: { templateId: string; body: UpdateTemplateBody; now: Date },
): Promise<{ templateId: string; version: number }> {
  const template = await loadTemplate(work.db, request.templateId);
  const { name, archived } = request.body;
  await work.db.template.update({
    where: { id: template.id },
    data: {
      name,
      archivedAt: archived === undefined ? undefined : archived ? request.now : null,
    },
    select: { id: true },
  });
  return { templateId: template.id, version: template.currentVersion };
}

/**
 * Installs our default templates that the organisation does not have yet.
 * Safe to run twice.
 *
 * @returns How many were installed
 */
export async function installDefaultTemplates(work: TemplateWork): Promise<{ installed: number }> {
  const keys = DEFAULT_TEMPLATES.map((template) => template.key);
  const existing = await work.db.template.findMany({
    where: { defaultKey: { in: keys } },
    select: { defaultKey: true },
  });
  const installed = new Set(existing.map((template) => template.defaultKey));
  const missing = DEFAULT_TEMPLATES.filter((template) => !installed.has(template.key));
  // A fixed list of four, written once per organisation: each needs its template's ID for
  // its first version, which createMany does not return on MongoDB.
  for (const template of missing) {
    await createTemplate(
      work,
      {
        kind: template.kind,
        name: template.name,
        language: template.language,
        body: template.body,
      },
      template.key,
    );
  }
  return { installed: missing.length };
}
