import { buttonVariants, EmptyState } from '@aos/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import {
  AllDoneIllustration,
  ComingLaterIllustration,
  ErrorIllustration,
  NoAccessIllustration,
  NoRecordsIllustration,
  NoResultsIllustration,
  NotFoundIllustration,
} from '@/illustrations';
import { ApiError } from '@/lib/api-client';
import { restrictionMessage } from '@/lib/restricted-errors';

const LINK_CLASS = buttonVariants({ variant: 'secondary', size: 'sm' });

/** A page address that does not exist. Used by the router for every unknown path. */
export function NotFoundState({ headingLevel = 1 }: { headingLevel?: 1 | 2 }) {
  return (
    <EmptyState
      headingLevel={headingLevel}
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

/**
 * One record that cannot be shown. The API answers "not found" both for a
 * record that does not exist and for one outside the person's scope, so the
 * words cover both without saying which.
 */
export function RecordNotFoundState(props: {
  title: string;
  description: string;
  action: ReactNode;
}) {
  // Always the whole page: the record's own title never loaded.
  return <EmptyState illustration={NotFoundIllustration} headingLevel={1} {...props} />;
}

/** A list or table with nothing in it. Say what would appear here, and offer the way to add one. */
export function NoRecordsState(props: { title: string; description: string; action?: ReactNode }) {
  return <EmptyState illustration={NoRecordsIllustration} {...props} />;
}

/** A search or a set of filters that matches nothing. Offer to clear them. */
export function NoResultsState(props: { title: string; description: string; action?: ReactNode }) {
  return <EmptyState illustration={NoResultsIllustration} {...props} />;
}

/** Nothing is due: a list of work that is empty because the work is done. */
export function AllDoneState(props: { title: string; description: string; action?: ReactNode }) {
  return <EmptyState illustration={AllDoneIllustration} {...props} />;
}

/** A part of a screen that a later part of the release adds. Says what it will hold. */
export function ComingLaterState(props: { title: string; description: string }) {
  return <EmptyState illustration={ComingLaterIllustration} {...props} />;
}

/**
 * The person is signed in but their role does not allow this.
 *
 * @param headingLevel - 1 when it is the whole page (see `PageNoAccess`), 2 inside a page with its own title
 */
export function NoAccessState({ headingLevel = 2 }: { headingLevel?: 1 | 2 }) {
  return (
    <EmptyState
      headingLevel={headingLevel}
      illustration={NoAccessIllustration}
      title="You do not have access to this"
      description="Ask the owner of your organisation if you need it."
    />
  );
}

/**
 * Something failed. Shows what the person can do and the request ID to quote
 * to support. Never shows the raw error: it may contain internal detail.
 */
export function ErrorState({
  error,
  onRetry,
  headingLevel = 2,
}: {
  error: unknown;
  onRetry?: () => void;
  /** 1 when the error is the whole page (see `PageError`). */
  headingLevel?: 1 | 2;
}) {
  if (error instanceof ApiError && error.code === 'forbidden') {
    return <NoAccessState headingLevel={headingLevel} />;
  }
  if (error instanceof ApiError && error.code === 'not_found') {
    return <NotFoundState headingLevel={headingLevel} />;
  }
  const restriction = restrictionMessage(error);
  if (restriction) {
    return (
      <EmptyState
        headingLevel={headingLevel}
        illustration={NoAccessIllustration}
        title="This cannot be done now"
        description={restriction}
      />
    );
  }

  const requestId = error instanceof ApiError ? error.requestId : undefined;
  return (
    <EmptyState
      headingLevel={headingLevel}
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
