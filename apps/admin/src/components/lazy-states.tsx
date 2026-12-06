import { lazy, Suspense } from 'react';

// The router's fallback screens. Loaded on first use: a normal visit never needs them,
// and they bring the illustrations and the class-merging helper with them.
const NotFound = lazy(() =>
  import('@/components/states').then((states) => ({ default: states.NotFoundState })),
);
const Failure = lazy(() =>
  import('@/components/states').then((states) => ({ default: states.ErrorState })),
);

export function LazyNotFoundState() {
  return (
    <Suspense fallback={null}>
      <NotFound />
    </Suspense>
  );
}

export function LazyErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <Suspense fallback={null}>
      <Failure error={error} onRetry={onRetry} />
    </Suspense>
  );
}
