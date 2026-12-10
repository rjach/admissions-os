import { type ReassignWorkResultSchema } from '@aos/shared';
import type * as z from 'zod/mini';
import { ApiError } from '@/lib/api-client';
import { failureSentence } from '@/lib/restricted-errors';

type ReassignResult = z.infer<typeof ReassignWorkResultSchema>;

/** What moved, as one sentence for the toast. */
export function movedSummary(result: ReassignResult): string {
  return `Students: ${String(result.students)}. Open leads: ${String(result.leads)}. Open tasks: ${String(result.tasks)}. WhatsApp conversations: ${String(result.conversations)}.`;
}

export function reassignFailure(error: unknown): string {
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'This person’s role cannot take all of this work. Choose a counsellor or manager for students and leads, and a documentation officer or manager for files.';
  }
  if (error instanceof ApiError && error.code === 'not_found') {
    return 'The person chosen is no longer active. Choose someone else.';
  }
  return failureSentence(error, 'Could not move the work. Try again.');
}
