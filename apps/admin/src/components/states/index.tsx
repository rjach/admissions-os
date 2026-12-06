import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { EmptyState } from '@/components/empty-state';
import {
  ErrorIllustration,
  NoAccessIllustration,
  NoRecordsIllustration,
  NotFoundIllustration,
} from '@/illustrations';
import { ApiError } from '@/lib/api-client';

const LINK_CLASS =
  'text-primary text-sm font-medium underline underline-offset-4 focus-visible:outline-2';

/** A page address that does not exist. Used by the router for every unknown path. */
export function NotFoundState() {
  return (
    <EmptyState
      illustration={NotFoundIllustration}
      title="Page not found"
      description="This page does not exist or has been moved."
      action={
        <Link to="/" className={LINK_CLASS}>
          Go to the home page
        </Link>
      }
    />
  );
}

/** A list or table with nothing in it. Say what would appear here, and offer the way to add one. */
export function NoRecordsState(props: { title: string; description: string; action?: ReactNode }) {
  return <EmptyState illustration={NoRecordsIllustration} {...props} />;
}

/** The person is signed in but their role does not allow this. */
export function NoAccessState() {
  return (
    <EmptyState
      illustration={NoAccessIllustration}
      title="You do not have access to this"
      description="Ask the platform owner if you need it."
    />
  );
}

/** The admin session ended: 30 minutes idle, 12 hours old, or access removed. */
export function SessionEndedState() {
  return (
    <EmptyState
      illustration={NoAccessIllustration}
      title="Your session has ended"
      description="Admin sessions end after 30 minutes without activity. Sign in again to continue."
      action={
        <Link to="/sign-in" className={LINK_CLASS}>
          Sign in again
        </Link>
      }
    />
  );
}

/**
 * Something failed. Shows what the person can do and the request ID to quote
 * to support. Never shows the raw error: it may contain internal detail.
 */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (error instanceof ApiError && error.code === 'unauthenticated') return <SessionEndedState />;
  if (error instanceof ApiError && error.code === 'forbidden') return <NoAccessState />;
  if (error instanceof ApiError && error.code === 'not_found') return <NotFoundState />;

  const requestId = error instanceof ApiError ? error.requestId : undefined;
  return (
    <EmptyState
      illustration={ErrorIllustration}
      title="Something went wrong"
      description={
        requestId
          ? `Please try again. If it keeps happening, tell support this reference: ${requestId}`
          : 'Please check your connection and try again.'
      }
      action={
        onRetry ? (
          <button type="button" onClick={onRetry} className={LINK_CLASS}>
            Try again
          </button>
        ) : null
      }
    />
  );
}
