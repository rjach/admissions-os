import { useQueryClient } from '@tanstack/react-query';
import { documentKeys } from '@/lib/documents-api';
import { homeKeys } from '@/lib/home-api';

/**
 * Refreshes what a change to one student's documents can move: the checklist
 * and versions of that file, the review queue, and the files on `/today`.
 */
export function useFileRefresh(studentId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [documentKeys.file(studentId), documentKeys.queues(), homeKeys.today()].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
}
