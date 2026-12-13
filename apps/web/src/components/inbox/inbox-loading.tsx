import { ListLoading, LoadingState } from '@aos/ui';

/*
  Loading states for the inbox and WhatsApp settings. This file imports only
  @aos/ui: route loading states stay in the first download, and anything they
  import comes with them (learning log, 7 December 2026).
*/

/** The conversation list while it loads. */
export function ConversationListLoading() {
  return <ListLoading rows={6} label="Loading conversations" />;
}

/** A conversation's messages or notes while they load. */
export function ThreadListLoading({ label }: { label: string }) {
  return <ListLoading rows={4} label={label} />;
}

/** One conversation while it loads: the height of its header, reply box and messages. */
export function ThreadLoading() {
  return <LoadingState label="Loading the conversation" size="lg" className="min-h-[60vh]" />;
}
