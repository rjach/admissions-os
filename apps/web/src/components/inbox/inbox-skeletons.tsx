import { ListSkeleton, Skeleton } from '@aos/ui';

/*
  Loading shapes for the inbox and WhatsApp settings. This file imports only
  @aos/ui: route skeletons stay in the first download, and anything they
  import comes with them (learning log, 7 December 2026).
*/

/** The conversation list while it loads: rows of name, time and a status line. */
export function ConversationListSkeleton() {
  return <ListSkeleton rows={6} label="Loading conversations" />;
}

/** A conversation's messages or notes while they load. */
export function ThreadListSkeleton({ label }: { label: string }) {
  return <ListSkeleton rows={4} label={label} />;
}

/** One conversation while it loads: a header, the reply box, then messages. */
export function ThreadSkeleton() {
  return (
    <div className="grid gap-6">
      <div className="grid gap-2.5" aria-hidden="true">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-72 max-w-full opacity-70" />
      </div>
      <Skeleton className="h-28" aria-hidden="true" />
      <ListSkeleton rows={4} label="Loading the conversation" />
    </div>
  );
}
