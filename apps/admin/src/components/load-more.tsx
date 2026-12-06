import { Button } from '@aos/ui';

/** Loads the next page of a list. Lists are never loaded whole. */
export function LoadMore({
  hasMore,
  loading,
  onLoad,
}: {
  hasMore: boolean;
  loading: boolean;
  onLoad: () => void;
}) {
  if (!hasMore) return null;
  return (
    <div className="mt-4 flex justify-center">
      <Button variant="secondary" size="sm" pending={loading} onClick={onLoad}>
        {loading ? 'Loading' : 'Show more'}
      </Button>
    </div>
  );
}
