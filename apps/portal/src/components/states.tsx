import { buttonVariants, EmptyState } from '@aos/ui';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import {
  AllDoneIllustration,
  ErrorIllustration,
  NoAccessIllustration,
  NoRecordsIllustration,
  NotFoundIllustration,
} from '@/illustrations';
import { t } from '@/i18n/t';
import { ApiError } from '@/lib/api-client';

const LINK_CLASS = buttonVariants({ variant: 'secondary', size: 'sm' });

/** An address that does not exist. Used by the router for every unknown path. */
export function NotFoundState() {
  return (
    <EmptyState
      illustration={NotFoundIllustration}
      title={t('state.notFound.title')}
      description={t('state.notFound.description')}
      action={
        <Link to="/home" className={LINK_CLASS}>
          {t('state.notFound.action')}
        </Link>
      }
    />
  );
}

/** A list with nothing in it: what would appear here, and when. */
export function NoRecordsState(props: {
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}) {
  return <EmptyState illustration={NoRecordsIllustration} {...props} />;
}

/** Nothing left to do. */
export function AllDoneState(props: { title: string; description: string; action?: ReactNode }) {
  return <EmptyState illustration={AllDoneIllustration} {...props} />;
}

/** The session ended between loading the page and this read. */
export function SessionEndedState() {
  return (
    <EmptyState
      illustration={NoAccessIllustration}
      title={t('state.sessionEnded.title')}
      description={t('state.sessionEnded.description')}
      action={
        <Link to="/sign-in" className={LINK_CLASS}>
          {t('state.sessionEnded.action')}
        </Link>
      }
    />
  );
}

/**
 * Something failed. Says what the student can do and gives the request ID to
 * quote to their counsellor. Never the raw error: it may hold internal detail.
 */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (error instanceof ApiError && error.code === 'unauthenticated') return <SessionEndedState />;
  if (error instanceof ApiError && error.code === 'not_found') return <NotFoundState />;
  const reference = error instanceof ApiError ? error.requestId : undefined;
  return (
    <EmptyState
      illustration={ErrorIllustration}
      title={t('state.error.title')}
      description={
        reference ? t('state.error.withReference', { reference }) : t('state.error.noReference')
      }
      action={
        onRetry ? (
          <button type="button" onClick={onRetry} className={LINK_CLASS}>
            {t('state.error.retry')}
          </button>
        ) : null
      }
    />
  );
}
