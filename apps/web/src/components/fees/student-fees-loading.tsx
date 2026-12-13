import { LoadingState } from '@aos/ui';

/**
 * One student's fees while they load, at the height of the four total tiles
 * and the first rows. Its own file because route loading states ship in the
 * first download; importing it must not bring the fee screens with it
 * (initial script budget, frontend.md).
 */
export function StudentFeesLoading() {
  return <LoadingState label="Loading fees" className="min-h-76" />;
}
