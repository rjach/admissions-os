import { useQueryClient } from '@tanstack/react-query';
import { visaKeys } from '@/lib/visa-api';

/**
 * Refreshes what a change to one visa case can move: its record and history,
 * the student's Visa tab, the board columns and the column counts.
 */
export function useVisaRefresh() {
  const queryClient = useQueryClient();
  return ({ visaCaseId, studentId }: { visaCaseId: string; studentId: string }) =>
    Promise.all(
      [
        visaKeys.detail(visaCaseId),
        visaKeys.history(visaCaseId),
        visaKeys.student(studentId),
        visaKeys.board(),
        visaKeys.stages('AU'),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}
