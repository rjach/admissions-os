import { lazy, Suspense } from 'react';

// The router's fallback pages. Loaded on first use: a normal visit never needs them,
// and they bring the illustrations with them.
const NotFound = lazy(() =>
  import('@/components/states').then((states) => ({ default: states.NotFoundState })),
);
const Failure = lazy(() =>
  import('@/components/states').then((states) => ({ default: states.ErrorState })),
);

export function LazyNotFoundState() {
  return (
    <Suspense fallback={null}>
      <div className="mx-auto max-w-2xl px-4 pt-10">
        <NotFound />
      </div>
    </Suspense>
  );
}

export function LazyErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <Suspense fallback={null}>
      <div className="mx-auto max-w-2xl px-4 pt-10">
        <Failure error={error} onRetry={onRetry} />
      </div>
    </Suspense>
  );
}
