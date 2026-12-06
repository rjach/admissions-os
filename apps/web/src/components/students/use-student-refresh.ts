import { useQueryClient } from '@tanstack/react-query';
import { homeKeys } from '@/lib/home-api';
import { studentKeys } from '@/lib/students-api';

/**
 * Refreshes what a change to one student can move: the record, its timeline,
 * the lists it appears in, and the counts on the dashboard and the day.
 */
export function useStudentRefresh(studentId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [
        studentKeys.detail(studentId),
        studentKeys.timeline(studentId),
        studentKeys.lists(),
        homeKeys.today(),
        homeKeys.dashboard(),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}
