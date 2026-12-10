import {
  AssignLeadBodySchema,
  ChangeLeadStageBodySchema,
  ConvertLeadBodySchema,
  ConvertLeadResultSchema,
  CreateLeadBodySchema,
  CreateLeadResultSchema,
  LeadBoardQuerySchema,
  LeadBoardSchema,
  LeadChangeResultSchema,
  LeadListItemSchema,
  LeadListQuerySchema,
  LeadParamsSchema,
  LeadSchema,
  LeadSearchBodySchema,
  NoteSchema,
  PageQuerySchema,
  pageOf,
  RecordLeadContactBodySchema,
  UpdateLeadBodySchema,
} from '@aos/shared';
import type { Clock } from '../../platform/auth/session';
import type { FieldKey } from '../../platform/field-encryption';
import { tenantRoute, type RegisteredRoute } from '../../platform/http/route';
import { findActorMemberId } from '../members';
import {
  assignLead,
  changeLeadStage,
  convertLead,
  createLead,
  leadBoard,
  listLeadNotes,
  listLeads,
  readLead,
  recordLeadContact,
  searchLeads,
  updateLead,
} from './leads.service';

export interface LeadDependencies {
  clock: Clock;
  /** Converting a lead creates a student, which may hold sealed fields. */
  fieldKey: FieldKey;
}

const leadResource = (result: { leadId: string }) => ({ type: 'lead', id: result.leadId });

/**
 * Lead routes: list, search, board, read, enquiry, update, stage, assign, contact,
 * convert, notes. Import and routing are Release 2.
 *
 * @returns The routes, for routes.ts
 */
export function leadRoutes(dependencies: LeadDependencies): RegisteredRoute[] {
  const { clock, fieldKey } = dependencies;
  return [
    tenantRoute({
      method: 'GET',
      url: '/leads',
      action: 'lead.read',
      input: { query: LeadListQuerySchema },
      output: pageOf(LeadListItemSchema),
      handler: async ({ db, actor, query }) =>
        listLeads(db, actor, await findActorMemberId(db, actor), query),
    }),
    tenantRoute({
      // Search text is personal data: it travels in a body, never a URL, and each search is audited.
      method: 'POST',
      url: '/leads/search',
      action: 'lead.search',
      // Open while suspended, and to a support session: a read sent as a POST.
      allowedWhileSuspended: true,
      allowedForSupport: true,
      input: { body: LeadSearchBodySchema },
      output: pageOf(LeadListItemSchema),
      audit: { action: 'lead.search', resource: () => ({ type: 'lead', id: 'search' }) },
      handler: async ({ db, actor, body }) =>
        searchLeads(db, actor, await findActorMemberId(db, actor), body),
    }),
    tenantRoute({
      method: 'GET',
      url: '/leads/board',
      action: 'lead.read',
      input: { query: LeadBoardQuerySchema },
      output: LeadBoardSchema,
      handler: async ({ db, actor, query }) =>
        leadBoard(db, actor, await findActorMemberId(db, actor), query),
    }),
    tenantRoute({
      method: 'GET',
      url: '/leads/:leadId',
      action: 'lead.read',
      input: { params: LeadParamsSchema },
      output: LeadSchema,
      handler: async ({ db, actor, params }) =>
        readLead(db, actor, await findActorMemberId(db, actor), params.leadId),
    }),
    tenantRoute({
      method: 'POST',
      url: '/leads',
      action: 'lead.create',
      input: { body: CreateLeadBodySchema },
      output: CreateLeadResultSchema,
      // `enquiry`, not `create`: a known number records the enquiry against the existing lead.
      audit: { action: 'lead.enquiry', resource: leadResource },
      handler: async ({ db, actor, body }) =>
        createLead(db, actor, await findActorMemberId(db, actor), body),
    }),
    tenantRoute({
      method: 'PATCH',
      url: '/leads/:leadId',
      action: 'lead.update',
      input: { params: LeadParamsSchema, body: UpdateLeadBodySchema },
      output: LeadChangeResultSchema,
      audit: { action: 'lead.update', resource: leadResource },
      handler: async ({ db, actor, params, body }) =>
        updateLead(db, actor, await findActorMemberId(db, actor), { leadId: params.leadId, body }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/leads/:leadId/stage',
      action: 'lead.update',
      input: { params: LeadParamsSchema, body: ChangeLeadStageBodySchema },
      output: LeadChangeResultSchema,
      audit: { action: 'lead.stage_change', resource: leadResource },
      handler: async ({ db, actor, params, body }) =>
        changeLeadStage(db, actor, await findActorMemberId(db, actor), {
          leadId: params.leadId,
          stage: body.stage,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/leads/:leadId/assign',
      action: 'lead.assign',
      input: { params: LeadParamsSchema, body: AssignLeadBodySchema },
      output: LeadChangeResultSchema,
      audit: { action: 'lead.assign', resource: leadResource },
      handler: async ({ db, actor, params, body }) =>
        assignLead(db, actor, await findActorMemberId(db, actor), {
          leadId: params.leadId,
          ownerMemberId: body.ownerMemberId,
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/leads/:leadId/contacts',
      action: 'lead.update',
      input: { params: LeadParamsSchema, body: RecordLeadContactBodySchema },
      output: LeadChangeResultSchema,
      audit: { action: 'lead.contact', resource: leadResource },
      handler: async ({ db, actor, params, body }) =>
        recordLeadContact(db, actor, await findActorMemberId(db, actor), {
          leadId: params.leadId,
          body,
          now: clock(),
        }),
    }),
    tenantRoute({
      method: 'POST',
      url: '/leads/:leadId/convert',
      action: 'lead.convert',
      input: { params: LeadParamsSchema, body: ConvertLeadBodySchema },
      output: ConvertLeadResultSchema,
      // On the student, so it opens the student's timeline.
      audit: {
        action: 'lead.convert',
        resource: (result) => ({ type: 'student', id: result.studentId }),
      },
      handler: async ({ db, actor, params, body }) =>
        convertLead(db, actor, await findActorMemberId(db, actor), fieldKey, {
          leadId: params.leadId,
          counsellorMemberId: body.counsellorMemberId,
        }),
    }),
    tenantRoute({
      method: 'GET',
      url: '/leads/:leadId/notes',
      action: 'lead.read',
      input: { params: LeadParamsSchema, query: PageQuerySchema },
      output: pageOf(NoteSchema),
      handler: async ({ db, actor, params, query }) =>
        listLeadNotes(db, actor, await findActorMemberId(db, actor), {
          leadId: params.leadId,
          page: query,
        }),
    }),
  ];
}
