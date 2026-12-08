import { useQueryClient } from '@tanstack/react-query';
import { inboxKeys } from '@/lib/inbox-api';

/**
 * After a change to one conversation: refresh it (detail, messages, notes,
 * templates) and the lists it appears in. Nothing else.
 *
 * @returns A function that refreshes and resolves when the active queries have answered
 */
export function useConversationRefresh(conversationId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: inboxKeys.conversation(conversationId) }),
      queryClient.invalidateQueries({ queryKey: inboxKeys.lists() }),
    ]);
}
