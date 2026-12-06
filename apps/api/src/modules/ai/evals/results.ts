import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EvalReportSchema, type EvalReport } from './evaluation';

const RESULTS_DIRECTORY = join(dirname(fileURLToPath(import.meta.url)), 'results');

/**
 * Where a purpose's last accepted evaluation result is kept, in the repository.
 *
 * @param purposeId - The purpose
 * @param directory - Another directory, for tests
 * @returns The file path
 */
export function resultPath(purposeId: string, directory = RESULTS_DIRECTORY): string {
  return join(directory, `${purposeId}.json`);
}

/**
 * Reads the stored result.
 *
 * @param path - The result file
 * @returns The report, or undefined when there is none yet
 * @throws Error when the file exists but is not a valid report
 */
export async function readStoredResult(path: string): Promise<EvalReport | undefined> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
  return EvalReportSchema.parse(JSON.parse(text));
}

/**
 * Stores a result as the new baseline.
 *
 * @param path - The result file
 * @param report - The report to keep
 */
export async function storeResult(path: string, report: EvalReport): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
}
