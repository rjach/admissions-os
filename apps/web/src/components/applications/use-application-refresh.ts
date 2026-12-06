import { useQueryClient } from '@tanstack/react-query';
import { applicationKeys } from '@/lib/applications-api';

/**
 * Refreshes what a change to one application can move: its record, history
 * and pack, the student's list, the board columns and the column counts.
 */
export function useApplicationRefresh() {
  const queryClient = useQueryClient();
  return ({ applicationId, studentId }: { applicationId?: string; studentId: string }) =>
    Promise.all(
      [
        applicationKeys.board(),
        applicationKeys.stages('AU'),
        applicationKeys.student(studentId),
        ...(applicationId
          ? [
              applicationKeys.detail(applicationId),
              applicationKeys.history(applicationId),
              applicationKeys.pack(applicationId),
            ]
          : []),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}
