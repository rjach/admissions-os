import { MAX_EXPORT_ROWS } from '@aos/shared';
import { toast } from '@aos/ui';
import { saveCsv, type CsvFile } from '@/lib/csv-download';

/**
 * Saves an export and says what was saved. A capped export says so, so the
 * person narrows the filter instead of trusting a partial file.
 */
export function deliverCsv(file: CsvFile & { rowCount: number; truncated: boolean }, done: string) {
  saveCsv(file);
  if (file.truncated) {
    toast.info(
      `${done}. Only the first ${MAX_EXPORT_ROWS.toLocaleString('en-GB')} rows are in the file: choose a shorter period or a narrower filter for the rest.`,
    );
    return;
  }
  toast.success(
    file.rowCount === 1
      ? `${done}, 1 row`
      : `${done}, ${file.rowCount.toLocaleString('en-GB')} rows`,
  );
}
