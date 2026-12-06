import { Button } from '@/components/ui/button';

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
      <Button variant="outline" disabled={loading} onClick={onLoad}>
        {loading ? 'Loading' : 'Load more'}
      </Button>
    </div>
  );
}
