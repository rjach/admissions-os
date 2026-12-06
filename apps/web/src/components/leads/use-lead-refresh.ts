import { useQueryClient } from '@tanstack/react-query';
import { homeKeys } from '@/lib/home-api';
import { leadKeys } from '@/lib/leads-api';

/**
 * Refreshes what a change to one lead can move: the lead, its notes, the
 * lists and board it sits in, and the follow-ups on the person's day.
 */
export function useLeadRefresh(leadId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [
        leadKeys.detail(leadId),
        leadKeys.notes(leadId),
        leadKeys.lists(),
        leadKeys.boards(),
        homeKeys.today(),
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}
