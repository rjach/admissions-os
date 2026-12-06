import * as z from 'zod/mini';
import { LEAD_STAGES, LeadListItemSchema } from './leads';
import { STUDENT_STAGES, StudentListItemSchema } from './students';
import { TaskSchema } from './tasks';

/** `/today` and the basic `/dashboard`. */

/** How many rows each `/today` list shows. The full lists are paginated elsewhere. */
export const TODAY_LIST_LIMIT = 20;

/**
 * The signed-in person's day: open tasks due in the next seven days (and
 * overdue ones), leads whose next action is due in that window, and files
 * assigned to them as documentation officer that are in the documents stage.
 * Unread chats arrive with the inbox. Each list holds at most TODAY_LIST_LIMIT
 * rows; its `total` says how many there are.
 */
export const TodaySchema = z.object({
  /** The end of the window: now plus seven days. */
  until: z.string(),
  tasks: z.object({ total: z.number(), items: z.array(TaskSchema) }),
  followUps: z.object({ total: z.number(), items: z.array(LeadListItemSchema) }),
  filesWaitingOnMe: z.object({ total: z.number(), items: z.array(StudentListItemSchema) }),
});

/** Counts only. No student or lead appears by name on the dashboard. */
export const DashboardSchema = z.object({
  branches: z.array(z.object({ id: z.string(), name: z.string() })),
  students: z.array(
    z.object({ branchId: z.string(), stage: z.enum(STUDENT_STAGES), count: z.number() }),
  ),
  leads: z.array(z.object({ branchId: z.string(), stage: z.enum(LEAD_STAGES), count: z.number() })),
});

export type Today = z.infer<typeof TodaySchema>;
export type Dashboard = z.infer<typeof DashboardSchema>;
