import * as z from 'zod/mini';
import { ObjectIdSchema } from './ids';
import { PageQuerySchema } from './pagination';
import { MemberRefSchema, ShortTextSchema, TimestampSchema } from './records';

/** Tasks: who does what by when, about a student, a lead, or nothing in particular. */

export const TASK_STATES = ['open', 'done'] as const;
export const TASK_SUBJECT_TYPES = ['student', 'lead'] as const;

export const TaskParamsSchema = z.strictObject({ taskId: ObjectIdSchema });

/**
 * With `studentId` or `leadId`: every task about that record, if the caller may
 * see it. Otherwise the tasks assigned to `assigneeMemberId`, or to the caller
 * when it is omitted. Ordered by due date, soonest first.
 */
export const TaskListQuerySchema = z.strictObject({
  ...PageQuerySchema.shape,
  state: z.optional(z.enum(TASK_STATES)),
  studentId: z.optional(ObjectIdSchema),
  leadId: z.optional(ObjectIdSchema),
  assigneeMemberId: z.optional(ObjectIdSchema),
});

export const TaskSchema = z.object({
  id: z.string(),
  title: z.string(),
  dueAt: z.string(),
  state: z.enum(TASK_STATES),
  assignee: z.nullable(MemberRefSchema),
  createdBy: z.nullable(MemberRefSchema),
  /** The record the task is about. The name is not included: open the record to see it. */
  subject: z.nullable(z.object({ type: z.enum(TASK_SUBJECT_TYPES), id: z.string() })),
  completedAt: z.nullable(z.string()),
  createdAt: z.string(),
});

export const CreateTaskBodySchema = z
  .strictObject({
    title: ShortTextSchema,
    dueAt: TimestampSchema,
    /** Omitted: the task is the creator's own. */
    assigneeMemberId: z.optional(ObjectIdSchema),
    studentId: z.optional(ObjectIdSchema),
    leadId: z.optional(ObjectIdSchema),
  })
  .check(
    z.refine(
      (body) => body.studentId === undefined || body.leadId === undefined,
      'A task is about a student or a lead, not both',
    ),
  );

export const UpdateTaskBodySchema = z
  .strictObject({
    title: z.optional(ShortTextSchema),
    dueAt: z.optional(TimestampSchema),
    assigneeMemberId: z.optional(ObjectIdSchema),
  })
  .check(z.refine((body) => Object.keys(body).length > 0, 'Send at least one field to change'));

export const TaskChangeResultSchema = z.object({ taskId: z.string() });

export type TaskListQuery = z.infer<typeof TaskListQuerySchema>;
export type Task = z.infer<typeof TaskSchema>;
export type CreateTaskBody = z.infer<typeof CreateTaskBodySchema>;
export type UpdateTaskBody = z.infer<typeof UpdateTaskBodySchema>;
